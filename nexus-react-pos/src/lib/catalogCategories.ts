// Icon positions follow categories.webp in row-major order.
export const categories = [
  'सर्व', 'किराणा', 'दुग्धजन्य', 'स्नॅक्स', 'पेय', 'मसाले',
  'वैयक्तिक काळजी', 'घरगुती', 'स्वच्छता', 'पूजा साहित्य', 'इतर',
] as const;

const rules: [number, RegExp][] = [
  [9, /agarbatti|incense|pooja|puja|camphor|diya|kumkum|धूप|अगरबत्ती|पूजा|कापूर|कुंकू/],
  [8, /laundry|detergent|dish ?wash|cleaner|phenyl|harpic|lizol|surf excel|washing|फिनाईल|सफाई|डिटर्जंट|भांडी|वॉशिंग/],
  [6, /soap|shampoo|tooth|brush|face cream|lotion|hair oil|diaper|sanitary|साबण|शाम्पू|शॅम्पू|पेस्ट|ब्रश|केसांचे तेल|क्रीम/],
  [3, /biscuit|cookie|chips|snack|bread|chocolate|namkeen|wafer|noodle|farsan|बिस्कि|वेफर|चॉकलेट|चिप्स|फरसाण|ब्रेड|चिवडा|शेव|खारी/],
  [4, /\b(tea|chai|coffee|juice|cola|soda|drink|water|chaha)\b|चहा|कॉफी|शरबत|सरबत|सोडा|ज्यूस/],
  [5, /masala|turmeric|chilli|jeera|haldi|pepper|cumin|spice|मसाल|हळद|जिर[ेा]|तिखट|मिरच|हिंग|धणे|दालचिनी/],
  [2, /ice cream|milk|ghee|butter|paneer|cheese|curd|yogurt|dahi|dudh|दूध|दुध|तूप|दही|लोणी|पनीर|चीज|बटर|ताक/],
  [7, /steel|utensil|bottle|foil|tissue|bucket|pan\b|plate|spoon|container|स्टील|चमचा|डबा|बाटली|बादली|ताट|पातेल/],
  [1, /rice|atta|oil|flour|sugar|salt|wheat|dal\b|lentil|grain|jaggery|तांदूळ|डाळ|तेल|गहू|साखर|मीठ|पीठ|रवा|मैदा|गूळ|पोहे|बेसन|कडधान्य/],
];

export function categoryFor(item: {name:string; name_eng?:string; name_marathi?:string; full_name_eng?:string}) {
  const names = [item.name, item.name_eng, item.name_marathi, item.full_name_eng]
    .filter(Boolean).join(' ').normalize().toLowerCase();
  return rules.find(([, pattern]) => pattern.test(names))?.[0] ?? 10;
}
