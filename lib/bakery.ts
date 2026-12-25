// An invented business. The recalls it is checked against are real; its deliveries, recipes and batches are not.
export type Line = { id: string; item: string; supplier: string; brand: string; name: string; size: string; received: string; code?: string; cost: number };
export type Recipe = { id: string; name: string; uses: string[] }; // item keys, or ids of other recipes
export type Batch = { id: string; recipe: string; made: string; portions: number };

export const business = "Larkspur Café & Bakery (invented)";

const rows: [string, string, string, string, string, string, string?, number?][] = [
  // item, supplier, brand, name, size, received, code on label, cost
  ["seasoning-sco", "Popcorn & Pantry Co", "Wildlife Seasoning", "Popping Topping Sour Cream & Onion", "1.6 oz", "2026-12-02", "057596", 41],
  ["seasoning-cheddar", "Popcorn & Pantry Co", "Wildlife Seasoning", "Popping Topping White Cheddar", "1.6 oz", "2026-12-02", "061120", 41],
  ["spring-mix", "Valley Produce", "organicgirl", "Baby Spring Mix", "16 oz", "2026-12-17", undefined, 63],
  ["arugula", "Valley Produce", "organicgirl", "Baby Arugula", "10 oz", "2026-12-17", undefined, 38],
  ["romaine", "Valley Produce", "Valley Farms", "Romaine Hearts", "3 ct", "2026-12-21", undefined, 29],
  ["bread-seed", "Northeast Bread Route", "Dave's Killer Bread", "Good Seed", "27 oz", "2026-12-15", "Dec 22 26", 58],
  ["bread-powerseed", "Northeast Bread Route", "Dave's Killer Bread", "Powerseed", "25 oz", "2026-12-22", "Jan 02 27", 55],
  ["bread-rye", "Northeast Bread Route", "Harbor Bakehouse", "Seeded Rye", "32 oz", "2026-12-21", "Dec 30 26", 44],
  ["choc-bar", "Sweet Supply", "Rize", "Cookies and Cream chocolate bar", "80 g", "2026-11-20", "032643", 96],
  ["choc-chips", "Sweet Supply", "Baker's Yard", "Semi-Sweet Chocolate Chips", "10 lb", "2026-12-01", "BY-7741", 72],
  ["cocoa", "Sweet Supply", "Baker's Yard", "Dutch Cocoa Powder", "5 lb", "2026-11-12", "BY-7102", 48],
  ["hummus", "Green Counter Foods", "Cedar Table", "Classic Hummus", "5 lb", "2026-12-19", undefined, 33],
  ["sour-cream", "Hilltop Dairy", "Hilltop", "Sour Cream", "5 lb", "2026-12-18", "H352", 21],
  ["cream-cheese", "Hilltop Dairy", "Hilltop", "Cream Cheese", "3 lb", "2026-12-18", "H350", 24],
  ["butter", "Hilltop Dairy", "Hilltop", "Unsalted Butter", "36 x 1 lb", "2026-12-11", "H338", 148],
  ["milk", "Hilltop Dairy", "Hilltop", "Whole Milk", "4 x 1 gal", "2026-12-23", "H356", 19],
  ["eggs", "Hilltop Dairy", "Stone Barn", "Large Eggs", "15 dozen", "2026-12-20", undefined, 52],
  ["flour", "Mill Street Grain", "Mill Street", "All-Purpose Flour", "50 lb", "2026-12-08", "M3420", 31],
  ["flour-ww", "Mill Street Grain", "Mill Street", "Whole Wheat Flour", "50 lb", "2026-12-08", "M3422", 34],
  ["oats", "Mill Street Grain", "Mill Street", "Rolled Oats", "25 lb", "2026-11-30", "M3341", 27],
  ["sugar", "Mill Street Grain", "White Crest", "Granulated Sugar", "50 lb", "2026-11-30", undefined, 39],
  ["brown-sugar", "Mill Street Grain", "White Crest", "Light Brown Sugar", "25 lb", "2026-11-30", undefined, 26],
  ["vanilla", "Sweet Supply", "Baker's Yard", "Pure Vanilla Extract", "32 oz", "2026-10-28", undefined, 88],
  ["almonds", "Popcorn & Pantry Co", "Orchard Row", "Sliced Almonds", "5 lb", "2026-12-02", "OR-2288", 46],
  ["fruit-cups", "Green Counter Foods", "Orchard Row", "Fruit Cocktail in Juice", "15 oz", "2026-12-10", "OR-2291", 30],
  ["tomato", "Valley Produce", "Valley Farms", "Roma Tomatoes", "25 lb", "2026-12-21", undefined, 28],
  ["onion", "Valley Produce", "Valley Farms", "Yellow Onions", "25 lb", "2026-12-14", undefined, 17],
  ["olive-oil", "Green Counter Foods", "Casa Verde", "Extra Virgin Olive Oil", "3 L", "2026-11-25", "CV118", 42],
  ["turkey", "Deli Direct", "Oak Smoke", "Sliced Turkey Breast", "5 lb", "2026-12-20", "OS-355", 47],
  ["cheddar", "Hilltop Dairy", "Hilltop", "Sharp Cheddar Slices", "5 lb", "2026-12-18", "H351", 31],
];

export const lines: Line[] = rows.map(([item, supplier, brand, name, size, received, code, cost], i) => ({
  id: `L${String(i + 1).padStart(2, "0")}`, item, supplier, brand, name, size, received, code, cost: cost ?? 0,
}));

export const recipes: Recipe[] = [
  { id: "dip", name: "Sour cream & onion dip", uses: ["sour-cream", "seasoning-sco", "onion"] },
  { id: "chips-plate", name: "House chips with dip", uses: ["dip", "olive-oil"] },
  { id: "turkey-seed", name: "Turkey on Good Seed", uses: ["bread-seed", "turkey", "cheddar", "tomato", "dip"] },
  { id: "tomato-toast", name: "Tomato toast on Powerseed", uses: ["bread-powerseed", "tomato", "olive-oil"] },
  { id: "garden-salad", name: "Garden salad", uses: ["spring-mix", "tomato", "olive-oil"] },
  { id: "arugula-salad", name: "Arugula almond salad", uses: ["arugula", "almonds", "olive-oil"] },
  { id: "hummus-wrap", name: "Hummus wrap", uses: ["hummus", "spring-mix", "tomato"] },
  { id: "cc-cookie", name: "Cookies & cream cookie", uses: ["choc-bar", "flour", "butter", "brown-sugar", "eggs"] },
  { id: "chip-cookie", name: "Chocolate chip cookie", uses: ["choc-chips", "flour", "butter", "brown-sugar", "eggs", "vanilla"] },
  { id: "cookie-box", name: "Holiday cookie box", uses: ["cc-cookie", "chip-cookie"] },
  { id: "brownie", name: "Cocoa brownie", uses: ["cocoa", "flour", "butter", "sugar", "eggs"] },
  { id: "granola", name: "Almond granola", uses: ["oats", "almonds", "brown-sugar"] },
];

export const batches: Batch[] = [
  { id: "B101", recipe: "cc-cookie", made: "2026-11-18", portions: 48 },
  { id: "B102", recipe: "cc-cookie", made: "2026-12-12", portions: 60 },
  { id: "B103", recipe: "dip", made: "2026-11-28", portions: 30 },
  { id: "B104", recipe: "dip", made: "2026-12-19", portions: 40 },
  { id: "B105", recipe: "turkey-seed", made: "2026-12-20", portions: 18 },
  { id: "B106", recipe: "garden-salad", made: "2026-12-18", portions: 22 },
  { id: "B107", recipe: "hummus-wrap", made: "2026-12-19", portions: 16 },
  { id: "B108", recipe: "cookie-box", made: "2026-12-13", portions: 25 },
  { id: "B109", recipe: "chip-cookie", made: "2026-12-12", portions: 60 },
  { id: "B110", recipe: "brownie", made: "2026-12-21", portions: 36 },
  { id: "B111", recipe: "arugula-salad", made: "2026-12-18", portions: 14 },
  { id: "B112", recipe: "granola", made: "2026-12-09", portions: 40 },
];
