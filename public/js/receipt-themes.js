// triggerType is stored on new keepsakes. Older records retain their printed stamp.
const RECEIPT_THEMES = Object.freeze({
  ROYAL_FLUSH: {
    name: "皇家同花顺", stamp: "皇家同花顺", previewRank: "皇家同花顺",
    foil: { highlight: "#fff3c4", metal: "#d4af37", shadow: "#7a5c18", sheen: "rgb(243 223 155 / .10)" },
  },
  STRAIGHT_FLUSH: {
    name: "同花顺", stamp: "同花顺", previewRank: "同花顺",
    foil: { highlight: "#fff", metal: "#b8c8dc", shadow: "#52647a", sheen: "rgb(210 232 255 / .12)" },
  },
  FOUR_OF_A_KIND: {
    name: "四条", stamp: "四条", previewRank: "四条",
    foil: { highlight: "#fff8dc", metal: "#d8b765", shadow: "#9a782c", sheen: "rgb(255 239 151 / .11)" },
  },
  MASSIVE_POT: {
    name: "超大底注", stamp: "大底池制霸", previewRank: "三条",
    foil: { highlight: "#f5c7a9", metal: "#b85d3b", shadow: "#592314", sheen: "rgb(224 130 88 / .09)" },
  },
});

const ReceiptThemes = (() => {
  const byStamp = new Map(Object.entries(RECEIPT_THEMES).map(([type, theme]) => [theme.stamp, type]));

  function apply(element, { triggerType, stamp }) {
    const type = Object.hasOwn(RECEIPT_THEMES, triggerType) ? triggerType : byStamp.get(stamp);
    if (!type) return;
    const theme = RECEIPT_THEMES[type];
    element.dataset.receiptTheme = type;
    for (const [key, value] of Object.entries(theme.foil)) element.style.setProperty("--receipt-foil-" + key, value);
    return theme;
  }

  return { apply, typeForStamp: stamp => byStamp.get(stamp) };
})();
