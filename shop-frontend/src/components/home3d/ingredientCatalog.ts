// Maps product names to their ingredient labels (menu subtitles) and a drink colour (accents, placeholder bottle).

export type IngredientKind =
  | "apple" | "pear" | "pineapple" | "cucumber" | "melon" | "watermelon" | "leafy" | "kale" | "celery"
  | "guava" | "ginger" | "orange" | "carrot" | "lemon" | "passion" | "bellPepper" | "pomegranate" | "beet"
  | "papaya" | "soursop" | "dragonfruit" | "jicama" | "banana" | "mango" | "strawberry" | "raspberry"
  | "grape" | "avocado" | "oat" | "chia" | "sesame" | "cashew" | "almond" | "macadamia" | "walnut"
  | "pistachio" | "lotusSeed" | "coconut" | "corn" | "pumpkin" | "taro" | "purpleSweetPotato"
  | "mungBean" | "redBean" | "blackBean" | "brownRice" | "goji" | "redDate" | "cacao" | "spirulina"
  | "mint";

export interface Ingredient {
  kind: IngredientKind;
  label: string;
}

// [keyword, kind, label] — matched on whole words, longest phrases first
const KEYWORDS: [string, IngredientKind, string][] = [
  ["tảo spirulina", "spirulina", "Tảo spirulina"], ["spirulina", "spirulina", "Tảo spirulina"],
  ["khoai lang tím", "purpleSweetPotato", "Khoai lang tím"], ["khoai môn", "taro", "Khoai môn"],
  ["dưa leo", "cucumber", "Dưa leo"], ["dưa lưới", "melon", "Dưa lưới"], ["dưa hấu", "watermelon", "Dưa hấu"],
  ["cần tây", "celery", "Cần tây"], ["cải xoăn", "kale", "Cải xoăn"], ["bó xôi", "leafy", "Bó xôi"],
  ["chanh leo", "passion", "Chanh leo"], ["chanh dây", "passion", "Chanh dây"], ["ớt chuông", "bellPepper", "Ớt chuông"],
  ["củ dền", "beet", "Củ dền"], ["củ đậu", "jicama", "Củ đậu"], ["cà rốt", "carrot", "Cà rốt"],
  ["đu đủ", "papaya", "Đu đủ"], ["mãng cầu", "soursop", "Mãng cầu"], ["thanh long", "dragonfruit", "Thanh long"],
  ["mâm xôi", "raspberry", "Mâm xôi"], ["yến mạch", "oat", "Yến mạch"], ["hạt chia", "chia", "Hạt chia"],
  ["mè đen", "sesame", "Mè đen"], ["hạt điều", "cashew", "Hạt điều"], ["hạnh nhân", "almond", "Hạnh nhân"],
  ["óc chó", "walnut", "Óc chó"], ["hạt dẻ cười", "pistachio", "Hạt dẻ cười"], ["hạt sen", "lotusSeed", "Hạt sen"],
  ["dừa non", "coconut", "Dừa non"], ["ngô vàng", "corn", "Ngô vàng"], ["bí đỏ", "pumpkin", "Bí đỏ"],
  ["đậu xanh", "mungBean", "Đậu xanh"], ["đậu đỏ", "redBean", "Đậu đỏ"], ["đỗ đen", "blackBean", "Đỗ đen"],
  ["gạo lứt", "brownRice", "Gạo lứt"], ["kỷ tử", "goji", "Kỷ tử"], ["kì tử", "goji", "Kỷ tử"], ["kỳ tử", "goji", "Kỷ tử"],
  ["táo đỏ", "redDate", "Táo đỏ"], ["macca", "macadamia", "Macca"], ["cacao", "cacao", "Cacao"],
  ["kale", "kale", "Kale"], ["bina", "leafy", "Bina"], ["táo", "apple", "Táo"], ["dứa", "pineapple", "Dứa"],
  ["thơm", "pineapple", "Thơm"], ["lê", "pear", "Lê"], ["ổi", "guava", "Ổi"], ["gừng", "ginger", "Gừng"],
  ["ginger", "ginger", "Gừng"], ["cam", "orange", "Cam"], ["chanh", "lemon", "Chanh"], ["lựu", "pomegranate", "Lựu"],
  ["dền", "beet", "Củ dền"], ["chuối", "banana", "Chuối"], ["xoài", "mango", "Xoài"], ["dâu", "strawberry", "Dâu"],
  ["nho", "grape", "Nho"], ["bơ", "avocado", "Bơ"], ["ngô", "corn", "Ngô"], ["mango", "mango", "Xoài"],
  ["berry", "strawberry", "Dâu"], ["avocado", "avocado", "Bơ"], ["banana", "banana", "Chuối"],
].sort((a, b) => b[0].length - a[0].length) as [string, IngredientKind, string][];

// Signature smoothies whose names don't list their ingredients (recipes from the product photos)
const SIGNATURE: Record<string, { ingredients: [IngredientKind, string][]; liquid: string }> = {
  "blue calm": {
    ingredients: [["spirulina", "Tảo spirulina"], ["banana", "Chuối"], ["pear", "Lê"], ["oat", "Yến mạch"]],
    liquid: "#86acc9",
  },
  "clean green": {
    ingredients: [["pineapple", "Dứa"], ["apple", "Táo"], ["cucumber", "Dưa leo"], ["leafy", "Bina"], ["oat", "Yến mạch"], ["chia", "Hạt chia"]],
    liquid: "#78a83a",
  },
  "nutty grapevine": {
    ingredients: [["grape", "Nho"], ["pineapple", "Dứa"], ["apple", "Táo"], ["oat", "Yến mạch"], ["cashew", "Hạt điều"]],
    liquid: "#d49aa5",
  },
  "berry mango bliss": {
    ingredients: [["strawberry", "Dâu"], ["raspberry", "Mâm xôi"], ["mango", "Xoài"], ["oat", "Yến mạch"]],
    liquid: "#df6a80",
  },
  "avocado green": {
    ingredients: [["kale", "Kale"], ["avocado", "Bơ"], ["banana", "Chuối"], ["oat", "Yến mạch"], ["cashew", "Hạt điều"]],
    liquid: "#a5c25e",
  },
};

// Juice colour + how strongly the ingredient tints the drink
const JUICE: Record<IngredientKind, [string, number]> = {
  apple: ["#f0cf73", 1], pear: ["#ece0a4", 1], pineapple: ["#f5cf4f", 1.2], cucumber: ["#9cc56b", 2],
  melon: ["#f3b36b", 1.5], watermelon: ["#ee5a5a", 3], leafy: ["#5f9a3a", 3.5], kale: ["#4f8a34", 3.5],
  celery: ["#8fbf5a", 3], guava: ["#dfe7b0", 1], ginger: ["#f1d9a0", 0.6], orange: ["#f7a334", 2.5],
  carrot: ["#f08a2c", 3], lemon: ["#f4ea8c", 0.6], passion: ["#f2b53a", 2], bellPepper: ["#e8452f", 3],
  pomegranate: ["#8e1f3f", 4], beet: ["#7a1438", 5], papaya: ["#f59a4d", 2.5], soursop: ["#f3f1e6", 1],
  dragonfruit: ["#d63c85", 4.5], jicama: ["#f3efe0", 0.8], banana: ["#f4e7b5", 0.8], mango: ["#f7b733", 2.5],
  strawberry: ["#e8506a", 3], raspberry: ["#d6365e", 3], grape: ["#8a3a6b", 3], avocado: ["#b7c96a", 2],
  oat: ["#e9dcc0", 0.6], chia: ["#d8d2c4", 0.2], sesame: ["#6a645e", 1.5], cashew: ["#efe2c8", 1],
  almond: ["#e8d6b8", 1], macadamia: ["#f0e6cf", 1], walnut: ["#c9b08e", 1], pistachio: ["#b9c98a", 1.5],
  lotusSeed: ["#f2ead6", 0.8], coconut: ["#f7f3ea", 1], corn: ["#f5d76e", 2], pumpkin: ["#f2a23c", 2.5],
  taro: ["#c9b3d9", 2.5], purpleSweetPotato: ["#8e5bb5", 3.5], mungBean: ["#d6e3b0", 1.5], redBean: ["#b77777", 2],
  blackBean: ["#6b5a64", 2.5], brownRice: ["#cdb592", 1], goji: ["#e2583e", 1], redDate: ["#a0412f", 1],
  cacao: ["#6b4631", 4], spirulina: ["#3f8fa8", 5], mint: ["#9fd39a", 0.5],
};

// Ginger shots are named by colour instead of ingredients
const GINGER_COLORS: [string, string][] = [
  ["xanh biển", "#3b8fd0"], ["xanh lá", "#8cc63f"], ["vàng", "#f2c230"], ["đỏ", "#d9362f"],
];

const normalize = (s: string) =>
  ` ${(s || "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

const blend = (parts: [string, number][]) => {
  let r = 0, g = 0, b = 0, total = 0;
  parts.forEach(([hex, w]) => {
    const n = parseInt(hex.slice(1), 16);
    r += ((n >> 16) & 255) * w;
    g += ((n >> 8) & 255) * w;
    b += (n & 255) * w;
    total += w;
  });
  const to = (v: number) => Math.round(v / total).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
};

export interface BottleSpec {
  key: string;
  liquid: string;
  ingredients: Ingredient[];
}

export function getBottleSpec(product: { id: number; ten_san_pham: string }): BottleSpec {
  const name = normalize(product.ten_san_pham);
  const signatureKey = Object.keys(SIGNATURE).find((k) => name.includes(` ${k}`));
  if (signatureKey) {
    const sig = SIGNATURE[signatureKey];
    return {
      key: String(product.id),
      liquid: sig.liquid,
      ingredients: sig.ingredients.map(([kind, label]) => ({ kind, label })),
    };
  }

  let text = name;
  const found: Ingredient[] = [];
  KEYWORDS.forEach(([kw, kind, label]) => {
    const needle = ` ${kw} `;
    if (!text.includes(needle)) return;
    text = text.split(needle).join(" | ");
    if (!found.some((f) => f.kind === kind)) found.push({ kind, label });
  });

  let liquid = found.length ? blend(found.map((f) => JUICE[f.kind])) : "#eadfca";
  if (found.some((f) => f.kind === "ginger")) {
    const color = GINGER_COLORS.find(([kw]) => name.includes(` ${kw} `));
    if (color) liquid = color[1];
  }

  return { key: String(product.id), liquid, ingredients: found };
}
