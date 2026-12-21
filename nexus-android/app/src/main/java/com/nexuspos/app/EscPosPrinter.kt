package com.nexuspos.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * Hybrid ESC/POS receipt builder:
 *   - English text  → text mode (~1 byte/char, instant)
 *   - Item rows     → per-row bitmap with fixed pixel columns for perfect alignment
 */
object EscPosPrinter {

    private const val LINE_CHARS = 48
    private const val PAPER_W    = 576   // 80 mm at 203 DPI

    // Fixed right-edge X for each numeric column (pixels on 576px paper)
    private const val MARGIN_PX  = 4f
    private const val COL_QTY    = 395f   // Qty right edge
    private const val COL_RATE   = 475f   // Rate right edge (full bill only)
    private const val COL_AMT    = 555f   // Amt right edge (fixed)
    private const val NAME_MAX_W = 210f   // max px width for name text (4→214px)

    // Short bill has no Rate column
    private const val SB_COL_QTY = 390f

    // ── ESC/POS commands ──────────────────────────────────────────────────────
    private val INIT        = cmd(0x1B, 0x40)
    private val ALIGN_LEFT  = cmd(0x1B, 0x61, 0x00)
    private val ALIGN_CTR   = cmd(0x1B, 0x61, 0x01)
    private val ALIGN_RIGHT = cmd(0x1B, 0x61, 0x02)
    private val BOLD_ON     = cmd(0x1B, 0x45, 0x01)
    private val BOLD_OFF    = cmd(0x1B, 0x45, 0x00)
    private val DBL_WH      = cmd(0x1D, 0x21, 0x11)
    private val DBL_H       = cmd(0x1D, 0x21, 0x01)
    private val NORMAL_SIZE = cmd(0x1D, 0x21, 0x00)
    private val LF          = byteArrayOf(0x0A)
    private val FEED_CUT    = cmd(0x1B, 0x64, 0x02, 0x1D, 0x56, 0x41, 0x00)

    // ── Public entry point ────────────────────────────────────────────────────

    @Suppress("UNUSED_PARAMETER")
    fun buildReceipt(json: JSONObject, context: Context): ByteArray {
        val out = ByteArrayOutputStream()
        // The shop's own name, tagline, address, phone, footer and logo come with every receipt (web app → "shop")
        val shop     = json.optJSONObject("shop")
        val shopName = shop?.optString("name", "").orEmpty().trim()
        val tagline  = shop?.optString("tagline", "").orEmpty().trim()
        val address  = shop?.optString("address", "").orEmpty().trim()
        val phoneNo  = shop?.optString("phone", "").orEmpty().trim()
        val footer   = shop?.optString("footer", "").orEmpty().trim().ifEmpty { "Thank You - Visit Again!" }

        val ps       = json.optJSONObject("printStyle")
        val fontFam  = ps?.optString("fontFamily", "sans").orEmpty().ifEmpty { "sans" }

        fun psShow(key: String, def: Boolean = true) = ps?.optJSONObject(key)?.optBoolean("show", def) ?: def
        fun psAlign(key: String, def: String = "center") = ps?.optJSONObject(key)?.optString("align", def).orEmpty().ifEmpty { def }
        fun psXPct(key: String, def: Int = 50): Int {
            val blk = ps?.optJSONObject(key) ?: return def
            return if (blk.has("xPct")) blk.optInt("xPct", def).coerceIn(0, 100)
            else when (blk.optString("align", "center")) {
                "left" -> 0
                "right" -> 100
                else -> def
            }
        }
        fun psSize(key: String, def: Int) = ps?.optJSONObject(key)?.optInt("size", def) ?: def
        fun psBold(key: String, def: Boolean) = ps?.optJSONObject(key)?.optBoolean("bold", def) ?: def
        fun psText(key: String): String? {
            val blk = ps?.optJSONObject(key) ?: return null
            return if (blk.has("customText")) blk.optString("customText", "") else null
        }
        fun alignBytes(a: String) = when (a) {
            "left" -> ALIGN_LEFT
            "right" -> ALIGN_RIGHT
            else -> ALIGN_CTR
        }

        val itemsStyle    = ps?.optJSONObject("items")
        val itemFontSize  = (itemsStyle?.optInt("fontSize", 22) ?: 22).toFloat()
        val itemBold      = itemsStyle?.optBoolean("bold", false) ?: false
        val itemShowRate  = itemsStyle?.optBoolean("showRate", true) ?: true
        val itemSepStyle  = itemsStyle?.optString("separator", "dotted").orEmpty().ifEmpty { "dotted" }
        val customBlocks  = ps?.optJSONObject("customBlocks")

        val orderArr = ps?.optJSONArray("order")
        val defaultOrder = listOf("logo", "shopName", "tagline", "address", "phone", "billMeta", "items", "total", "qr", "footer")
        val orderList = if (orderArr != null && orderArr.length() > 0) {
            (0 until orderArr.length()).map { orderArr.optString(it, "") }.filter { it.isNotEmpty() }
        } else defaultOrder

        fun w(b: ByteArray) = out.write(b)
        fun nl()            = w(LF)
        fun text(s: String) = out.write(s.toByteArray(Charsets.UTF_8))
        fun line(s: String = "") { text(s); nl() }
        fun divider()       = line("-".repeat(LINE_CHARS))
        fun itemDivider()   { if (itemSepStyle != "none") w(renderItemDivider(itemSepStyle)) }

        w(INIT)

        val total       = json.optDouble("total", 0.0)
        val isShortBill = json.optBoolean("isShortBill", false) || !itemShowRate
        val items       = json.optJSONArray("items") ?: JSONArray()

        for (id in orderList) {
            when (id) {
                "logo" -> if (psShow("logo")) {
                    val logoSize = psSize("logo", 90).coerceIn(48, 200)
                    renderImage(shop?.optString("logo", "").orEmpty(), logoSize, smooth = true, xPct = psXPct("logo", 50))?.let { w(it) }
                }
                "shopName" -> if (psShow("shopName")) {
                    val sText = psText("shopName")?.takeIf { it.isNotBlank() } ?: shopName
                    if (sText.isNotEmpty()) {
                        val sXPct = psXPct("shopName", 50)
                        val sSize = psSize("shopName", 34).toFloat()
                        val sBold = psBold("shopName", true)
                        w(renderStyledText(sText, sSize, sBold, sXPct, fontFam))
                    }
                }
                "tagline", "address", "phone" -> if (psShow(id)) {
                    val fallback = when (id) {
                        "tagline" -> tagline
                        "address" -> address
                        else -> if (phoneNo.isNotEmpty()) "Ph: $phoneNo" else ""
                    }
                    val eText = psText(id) ?: fallback
                    if (eText.isNotEmpty()) {
                        w(renderStyledText(eText, psSize(id, 22).toFloat(), psBold(id, false), psXPct(id, 50), fontFam))
                    }
                }
                "billMeta" -> if (psShow("billMeta")) {
                    divider()
                    val mAlign = psAlign("billMeta", "left")
                    val mBold  = psBold("billMeta", false)
                    val metaObj = ps?.optJSONObject("billMeta")
                    val bLbl = metaObj?.optString("billNoLabel", "Bill No :").orEmpty().ifEmpty { "Bill No :" }
                    val dLbl = metaObj?.optString("dateLabel", "Date    :").orEmpty().ifEmpty { "Date    :" }
                    val cLbl = metaObj?.optString("customerLabel", "Customer:").orEmpty().ifEmpty { "Customer:" }
                    val pLbl = metaObj?.optString("mobileLabel", "Mobile  :").orEmpty().ifEmpty { "Mobile  :" }
                    w(alignBytes(mAlign))
                    if (mBold) w(BOLD_ON)
                    val note = psText("billMeta")?.trim().orEmpty()
                    if (note.isNotEmpty()) line(note)
                    line("$bLbl ${json.optString("receipt_no", "")}")
                    line("$dLbl ${json.optString("date", "")}")
                    val customer = json.optString("customerName", "")
                    val phone    = json.optString("customerPhone", "")
                    if (customer.isNotEmpty()) line("$cLbl $customer")
                    if (phone.isNotEmpty())    line("$pLbl $phone")
                    if (mBold) w(BOLD_OFF)
                    divider()
                }
                "items" -> {
                    val cItem  = itemsStyle?.optString("colItem", "Item").orEmpty().ifEmpty { "Item" }
                    val cQty   = itemsStyle?.optString("colQty", "Qty").orEmpty().ifEmpty { "Qty" }
                    val cRate  = itemsStyle?.optString("colRate", "Rate").orEmpty().ifEmpty { "Rate" }
                    val cAmt   = itemsStyle?.optString("colAmt", "Amt").orEmpty().ifEmpty { "Amt" }
                    val vAlign  = itemsStyle?.optString("valign", "top").orEmpty().ifEmpty { "top" }
                    val rowPad  = itemsStyle?.optInt("rowPad", 3) ?: 3
                    val pItem   = itemsStyle?.optInt("colItemPct", 44)?.coerceIn(20, 70) ?: 44
                    val pQty    = itemsStyle?.optInt("colQtyPct", 18)?.coerceIn(8, 35) ?: 18
                    val pRate   = if (isShortBill) 0 else (itemsStyle?.optInt("colRatePct", 18)?.coerceIn(8, 35) ?: 18)
                    val pAmt    = itemsStyle?.optInt("colAmtPct", 20)?.coerceIn(10, 40) ?: 20
                    val sumP    = (pItem + pQty + pRate + pAmt).coerceAtLeast(1).toFloat()
                    val usableW = PAPER_W - MARGIN_PX * 2
                    val nameW   = (usableW * (pItem / sumP)).coerceAtLeast(140f)
                    val qtyX    = MARGIN_PX + usableW * ((pItem + pQty) / sumP)
                    val rateX   = MARGIN_PX + usableW * ((pItem + pQty + pRate) / sumP)
                    val amtX    = PAPER_W - MARGIN_PX
                    w(renderHeaderRow(24f, isShortBill, cItem, cQty, cRate, cAmt, fontFam, qtyX, rateX, amtX))
                    divider()
                    for (i in 0 until items.length()) {
                        val item = items.getJSONObject(i)
                        val name = item.optString("name", "")
                        val qty  = item.optDouble("qty",   0.0)
                        val rate = item.optDouble("rate",  0.0)
                        val amt  = item.optDouble("total", 0.0)
                        val unit = item.optString("cartUnit", item.optString("unit", ""))

                        val displayName = "${i + 1}. $name"
                        val qtyStr      = if (unit.isNotEmpty()) "${fmtN(qty)} $unit" else fmtN(qty)

                        w(renderItemRow(displayName, qtyStr, fmtN(rate), fmtN(amt), itemFontSize, isShortBill, itemBold, fontFam, vAlign, rowPad, nameW, qtyX, rateX, amtX))
                        if (i < items.length() - 1) itemDivider()
                    }
                    divider()
                }
                "total" -> if (psShow("total")) {
                    val totalObj = ps?.optJSONObject("total")
                    val tLabel = psText("total")?.takeIf { it.isNotBlank() } ?: "TOTAL"
                    val curr   = totalObj?.optString("currencyLabel", "Rs.") ?: "Rs."
                    val tBold  = psBold("total", true)
                    val tSize  = psSize("total", 30).toFloat()
                    val lblX   = totalObj?.optInt("labelXPct", 0)?.coerceIn(0, 100) ?: 0
                    val valX   = totalObj?.optInt("valueXPct", 100)?.coerceIn(0, 100) ?: 100
                    val padY   = totalObj?.optInt("padY", 5)?.coerceIn(1, 20) ?: 5
                    w(renderTotalRow(tLabel, "$curr${fmtN(total)}", tSize, tBold, lblX, valX, padY, fontFam))
                    divider()
                }
                "qr" -> if (psShow("qr")) {
                    val qrXPct = psXPct("qr", 50)
                    val qrCap  = ps?.optJSONObject("qr")?.optString("caption", "Scan to pay") ?: "Scan to pay"
                    val curr   = ps?.optJSONObject("total")?.optString("currencyLabel", "Rs.") ?: "Rs."
                    // Print at native 1:1 pixel size (widthPx = 0) so integer module grid is never distorted
                    renderImage(json.optString("upiQr", ""), 0, smooth = false, xPct = qrXPct)?.let {
                        w(alignBytes(if (qrXPct <= 25) "left" else if (qrXPct >= 75) "right" else "center"))
                        if (qrCap.isNotEmpty()) line("$qrCap $curr${fmtN(total)}")
                        w(it)
                    }
                }
                "footer" -> if (psShow("footer")) {
                    val fText = psText("footer") ?: footer
                    if (fText.isNotEmpty()) {
                        w(renderStyledText("* $fText *", psSize("footer", 20).toFloat(), psBold("footer", false), psXPct("footer", 50), fontFam))
                    }
                }
                else -> {
                    val cb = customBlocks?.optJSONObject(id)
                    if (cb != null && cb.optBoolean("show", true)) {
                        when (cb.optString("kind", "text")) {
                            "divider" -> divider()
                            "spacer" -> nl()
                            else -> {
                                val cText = cb.optString("text", "")
                                if (cText.isNotEmpty()) {
                                    w(renderStyledText(
                                        cText,
                                        cb.optInt("size", 20).toFloat(),
                                        cb.optBoolean("bold", false),
                                        cb.optInt("xPct", 50).coerceIn(0, 100),
                                        fontFam
                                    ))
                                }
                            }
                        }
                    }
                }
            }
        }

        w(FEED_CUT)
        return out.toByteArray()
    }

    // ── Bitmap row renderers ──────────────────────────────────────────────────

    /**
     * A picture sent by the web app as a data URL ("data:image/…;base64,…"), `widthPx` wide (0 = as it is), centred:
     * the shop's logo, or the UPI QR (`smooth = false` keeps the QR squares sharp so phones can scan it). None → null.
     */
    private fun renderImage(dataUrl: String, widthPx: Int, smooth: Boolean = true, xPct: Int = 50): ByteArray? {
        if (dataUrl.isBlank()) return null
        return try {
            val bytes = Base64.decode(dataUrl.substringAfter(','), Base64.DEFAULT)
            val raw = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return null

            val logoW = if (widthPx > 0) widthPx else raw.width.coerceAtMost(PAPER_W)
            val logoH = (raw.height.toFloat() * logoW / raw.width).toInt()
            val scaled = if (logoW == raw.width && logoH == raw.height) raw else Bitmap.createScaledBitmap(raw, logoW, logoH, smooth)
            if (scaled !== raw) raw.recycle()

            val bm     = Bitmap.createBitmap(PAPER_W, logoH + 8, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bm)
            canvas.drawColor(Color.WHITE)
            val usable = (PAPER_W - MARGIN_PX * 2 - logoW).coerceAtLeast(0f)
            val xPos   = MARGIN_PX + usable * (xPct.coerceIn(0, 100) / 100f)
            canvas.drawBitmap(scaled, xPos, 4f, null)
            scaled.recycle()

            bitmapLineToEscPos(bm).also { bm.recycle() }
        } catch (_: Exception) {
            null
        }
    }

    /** Header row: customizable column labels, Rate skipped for short bills. */
    private fun renderHeaderRow(
        fontSize: Float,
        isShortBill: Boolean,
        colItem: String = "Item",
        colQtyLabel: String = "Qty",
        colRateLabel: String = "Rate",
        colAmtLabel: String = "Amt",
        fontFamily: String = "sans",
        qtyX: Float = COL_QTY,
        rateX: Float = COL_RATE,
        amtX: Float = COL_AMT
    ): ByteArray {
        val lineH    = (fontSize * 1.6f).toInt().coerceAtLeast(40)
        val baseline = fontSize + 4f
        val colQty   = if (isShortBill && qtyX == COL_QTY) SB_COL_QTY else qtyX
        val bm       = Bitmap.createBitmap(PAPER_W, lineH, Bitmap.Config.ARGB_8888)
        val canvas   = Canvas(bm)
        canvas.drawColor(Color.WHITE)

        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color    = Color.BLACK
            textSize = fontSize
            typeface = typefaceFor(fontFamily, true)
        }

        paint.textAlign = Paint.Align.LEFT
        canvas.drawText(colItem, MARGIN_PX, baseline, paint)

        paint.textAlign = Paint.Align.RIGHT
        canvas.drawText(colQtyLabel, colQty,  baseline, paint)
        if (!isShortBill) canvas.drawText(colRateLabel, rateX, baseline, paint)
        canvas.drawText(colAmtLabel, amtX, baseline, paint)

        return bitmapLineToEscPos(bm).also { bm.recycle() }
    }

    /**
     * Item row: name on the left (wraps to next line if too long),
     * qty/rate/amt each right-aligned at their own fixed column X.
     * Numbers always align with the first name line baseline.
     */
    private fun typefaceFor(family: String, bold: Boolean): Typeface {
        val base = when (family) {
            "mono" -> Typeface.MONOSPACE
            "serif" -> Typeface.SERIF
            else -> Typeface.DEFAULT
        }
        return Typeface.create(base, if (bold) Typeface.BOLD else Typeface.NORMAL)
    }

    private fun renderItemRow(
        displayName: String,
        qtyStr:      String,
        rateStr:     String,
        amtStr:      String,
        fontSize:    Float,
        isShortBill: Boolean = false,
        bold:        Boolean = false,
        fontFamily:  String = "sans",
        vAlign:      String = "top",
        rowPad:      Int = 3,
        nameMaxW:    Float = NAME_MAX_W,
        qtyX:        Float = COL_QTY,
        rateX:       Float = COL_RATE,
        amtX:        Float = COL_AMT
    ): ByteArray {
        val lineH  = (fontSize * 1.5f).toInt().coerceAtLeast(32)
        val colQty = if (isShortBill && qtyX == COL_QTY) SB_COL_QTY else qtyX
        val tf     = typefaceFor(fontFamily, bold)

        val namePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color    = Color.BLACK
            textSize = fontSize
            typeface = tf
        }
        val nameLines = wrapText(displayName, namePaint, nameMaxW)
        val padPx     = rowPad.coerceIn(1, 14) * 2
        val totalH    = (nameLines.size * lineH + padPx).coerceAtLeast(lineH + padPx)

        val bm     = Bitmap.createBitmap(PAPER_W, totalH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bm)
        canvas.drawColor(Color.WHITE)

        // Name lines — left side
        namePaint.textAlign = Paint.Align.LEFT
        val topY = fontSize + rowPad.coerceIn(1, 14).toFloat()
        for ((idx, ln) in nameLines.withIndex()) {
            canvas.drawText(ln, MARGIN_PX, topY + idx * lineH, namePaint)
        }

        // Numbers — vertical alignment across multi-line name (top / middle / bottom)
        val numPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color     = Color.BLACK
            textSize  = fontSize
            textAlign = Paint.Align.RIGHT
            typeface  = tf
        }
        val lastLineY = topY + (nameLines.size - 1) * lineH
        val numY = when (vAlign) {
            "middle" -> (topY + lastLineY) / 2f
            "bottom" -> lastLineY
            else -> topY
        }
        canvas.drawText(qtyStr, colQty,  numY, numPaint)
        if (!isShortBill) canvas.drawText(rateStr, rateX, numY, numPaint)
        canvas.drawText(amtStr, amtX, numY, numPaint)

        return bitmapLineToEscPos(bm).also { bm.recycle() }
    }

    /** Renders TOTAL label and Rs. value at independent horizontal percentages (0..100). */
    private fun renderTotalRow(
        label: String,
        valueText: String,
        fontSize: Float,
        bold: Boolean,
        labelXPct: Int,
        valueXPct: Int,
        padY: Int,
        fontFamily: String
    ): ByteArray {
        val h      = (fontSize * 1.4f + padY * 2).toInt().coerceAtLeast(40)
        val bm     = Bitmap.createBitmap(PAPER_W, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bm)
        canvas.drawColor(Color.WHITE)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color     = Color.BLACK
            textSize  = fontSize
            textAlign = Paint.Align.LEFT
            typeface  = typefaceFor(fontFamily, bold)
        }
        val baseline = h / 2f - (paint.descent() + paint.ascent()) / 2f
        val lblW = paint.measureText(label)
        val valW = paint.measureText(valueText)
        val lblUsable = (PAPER_W - MARGIN_PX * 2 - lblW).coerceAtLeast(0f)
        val valUsable = (PAPER_W - MARGIN_PX * 2 - valW).coerceAtLeast(0f)
        val lblX = MARGIN_PX + lblUsable * (labelXPct.coerceIn(0, 100) / 100f)
        val valX = MARGIN_PX + valUsable * (valueXPct.coerceIn(0, 100) / 100f)
        canvas.drawText(label, lblX, baseline, paint)
        canvas.drawText(valueText, valX, baseline, paint)
        return bitmapLineToEscPos(bm).also { bm.recycle() }
    }

    /** Full-width, faint 1px dotted/dashed separator between items. */
    private fun renderItemDivider(sepStyle: String = "dotted"): ByteArray {
        val h      = 10
        val bm     = Bitmap.createBitmap(PAPER_W, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bm)
        canvas.drawColor(Color.WHITE)
        val dash = if (sepStyle == "dashed") floatArrayOf(8f, 6f) else floatArrayOf(2f, 6f)
        val paint = Paint().apply {
            color       = Color.BLACK
            strokeWidth = 1f
            style       = Paint.Style.STROKE
            pathEffect  = android.graphics.DashPathEffect(dash, 0f)
        }
        val y = (h / 2).toFloat()
        canvas.drawLine(MARGIN_PX, y, PAPER_W - MARGIN_PX, y, paint)
        return bitmapLineToEscPos(bm).also { bm.recycle() }
    }

    /** One styled line drawn as an image (supports free horizontal xPct 0..100, bold, and font family). */
    private fun renderStyledText(
        text: String,
        fontSize: Float,
        bold: Boolean,
        xPct: Int = 50,
        fontFamily: String = "sans"
    ): ByteArray {
        val h  = (fontSize * 1.6f).toInt().coerceAtLeast(30)
        val bm = Bitmap.createBitmap(PAPER_W, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bm)
        canvas.drawColor(Color.WHITE)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color     = Color.BLACK
            textSize  = fontSize
            textAlign = Paint.Align.LEFT
            typeface  = typefaceFor(fontFamily, bold)
        }
        // Shrink long text to fit the paper
        while (paint.measureText(text) > PAPER_W - MARGIN_PX * 2 && paint.textSize > 14f) paint.textSize -= 1f
        val textW  = paint.measureText(text)
        val usable = (PAPER_W - MARGIN_PX * 2 - textW).coerceAtLeast(0f)
        val xPos   = MARGIN_PX + usable * (xPct.coerceIn(0, 100) / 100f)
        val baseline = h / 2f - (paint.descent() + paint.ascent()) / 2f
        canvas.drawText(text, xPos, baseline, paint)
        return bitmapLineToEscPos(bm).also { bm.recycle() }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private fun isPrinterText(s: String) = s.all { it.code in 0x20..0x7E }

    private fun wrapText(text: String, paint: Paint, maxW: Float): List<String> {
        val words = text.split(" ")
        val lines = mutableListOf<String>()
        var cur   = ""
        for (w in words) {
            val test = if (cur.isEmpty()) w else "$cur $w"
            if (paint.measureText(test) <= maxW) cur = test
            else { if (cur.isNotEmpty()) lines.add(cur); cur = w }
        }
        if (cur.isNotEmpty()) lines.add(cur)
        return lines.ifEmpty { listOf("") }
    }

    private fun bitmapLineToEscPos(bm: Bitmap): ByteArray {
        val w      = bm.width
        val h      = bm.height
        val bpr    = (w + 7) / 8
        val pixels = IntArray(w * h)
        bm.getPixels(pixels, 0, w, 0, 0, w, h)

        val out = ByteArrayOutputStream(8 + bpr * h)
        out.write(0x1D); out.write(0x76); out.write(0x30); out.write(0x00)
        out.write(bpr and 0xFF); out.write((bpr shr 8) and 0xFF)
        out.write(h   and 0xFF); out.write((h   shr 8) and 0xFF)

        for (y in 0 until h) {
            for (bx in 0 until bpr) {
                var byte = 0
                for (bit in 0 until 8) {
                    val x = bx * 8 + bit
                    if (x < w) {
                        val px  = pixels[y * w + x]
                        val lum = (Color.red(px) * 299 +
                                   Color.green(px) * 587 +
                                   Color.blue(px)  * 114) / 1000
                        if (lum < 128) byte = byte or (0x80 shr bit)
                    }
                }
                out.write(byte)
            }
        }
        return out.toByteArray()
    }

    private fun padBothEnds(left: String, right: String, width: Int): String {
        val space = (width - left.length - right.length).coerceAtLeast(1)
        return left + " ".repeat(space) + right
    }

    private fun fmtN(n: Double): String =
        if (n == n.toLong().toDouble()) n.toLong().toString()
        else "%.2f".format(n)

    private fun cmd(vararg bytes: Int) = ByteArray(bytes.size) { bytes[it].toByte() }
}
