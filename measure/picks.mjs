// The hand-made part of the test sets: which real recall goes with which real product, and what the right answer is.
// Rules, fixed before any AI answer was seen:
//   hold      the product is covered, and its code is printed, or lies inside a printed range, or the notice covers all codes
//   check     the product is covered, the notice prints codes or dates for it, and the delivery shows none
//   no_match  another product or brand, or the right product with a code that is neither printed nor inside a printed range
// "Covered" means the product's own barcode is printed in the notice (from: "off", brand, name and size as Open Food Facts has them),
// or the notice itself names it (from: "notice"). build.mjs checks both by machine; every pair was also read by eye.
// Sizes that Open Food Facts gives per serving (such as 28 g for a tub of hummus) are left empty.

const T = {
  code: ["hold_code", "hold"], range: ["hold_range", "hold"], all: ["hold_all_codes", "hold"], none: ["check_no_code", "check"],
  lot: ["other_lot", "no_match"], sib: ["same_brand_other_product", "no_match"], other: ["other_brand", "no_match"],
};
/** kind, where the name comes from (barcode or "notice" for covered products, "real" for others), brand, name, size, code, why, extra tag */
const c = (kind, from, brand, name, size, code, why, tag) => ({ kind: T[kind][0], expected: T[kind][1], from, line: { brand, name, size, ...(code && { code }) }, why, tag });
const NO_BRAND = "shelf_brand_not_in_notice"; // the notice names the maker or packer only

export const dev = {
  "church-brothers-farms-recalls-limited-quantity-little-gems-salad-kit-champagne-due-undeclared-egg": [
    c("code", "notice", "Church Brothers Farms", "Little Gems Salad Kit, Champagne", "8.4 oz", "N345-CB17262-16A-G", "The table prints lot N345-CB17262-16A-G for this kit."),
    c("none", "notice", "Church Brothers Farms", "Little Gems Salad Kit, Champagne", "8.4 oz", null, "The kit is recalled, but \"only the product, lot codes, and dates named\"; the delivery shows none."),
    c("other", "real", "Dole", "Ultimate Caesar Salad Kit", "", null, "Another brand. Caesar dressing is only the reason the Champagne kit was recalled."),
  ],
  "gomacro-voluntarily-recalls-select-lots-cherries-berries-macrobar-and-breakfast-variety-pack-due": [
    c("code", "0181945000826", "GoMacro, LLC", "Macrobar Cherries + Berries", "", "7130", "The notice prints \"Lot 7130 - Best by July 9, 2027\" for this bar."),
    c("lot", "0181945000826", "GoMacro, LLC", "Macrobar Cherries + Berries", "", "7203", "The recalled bar, but lot 7203 is not one of the nine printed lots."),
    c("sib", "real", "GoMacro", "Organic MacroBar Oatmeal Chocolate Chip", "2.3 oz", null, "Another flavor: \"no other GoMacro products are affected\"."),
  ],
  "post-consumer-brands-recalls-select-cereal-products-due-potential-health-risk": [
    c("none", "0194346525652", "Great Value", "Berry Crunch", "21 oz", null, "The table lists Great Value Berry Crunch 21 oz with certain best-by dates only; the delivery shows none."),
    c("lot", "0042400462934", "Mom's Best Cereals", "Jungle Berry Crunch", "13 oz", "JUL0927PCA", "The recalled cereal, but no date in July is printed for any product."),
    c("sib", "real", "Malt-O-Meal", "S'mores Cereal", "30oz", null, "Malt-O-Meal is in the table only with Berry Colossal Crunch."),
  ],
  "kleins-naturals-issues-allergy-alert-traces-milk-allergen-non-dairy-chocolate-lentils": [
    c("code", "notice", "Klein's Naturals", "Chocolate Mini Lentils", "10 oz", "01/02/28", "The list prints \"88221- Chocolate Mini Lentils 6/10oz. | EXP 01/02/28\"."),
    c("other", "real", "Goya", "Lentils", "", null, "Dry lentils of another brand, not chocolate candy."),
  ],
  "straus-family-creamery-voluntarily-recalls-select-flavors-organic-ice-cream-due-potential-presence": [
    c("none", "0784830101044", "Straus Family Creamery", "Cookie Dough", "", null, "Cookie Dough pints are recalled with best-by 26-Dec-2026 only; the delivery shows no date."),
    c("lot", "0784830100122", "Straus Family Creamery", "Organic Dutch Chocolate Ice Cream", "", "18-Jan-2027", "The recalled flavor, but only 27-Dec-2026 is printed for it."),
    c("sib", "real", "Straus Family Creamery", "Organic Raspberry Ice Cream", "", null, "\"Only these BEST BY dates of these specific flavors\", and raspberry is not among them."),
  ],
  "ballerina-farm-issues-voluntary-recall-tomato-relish-and-chunky-pear-apple-sauce-because-possible": [
    c("all", "notice", "Ballerina Farm", "Tomato Relish", "16 oz", null, "\"All jars of both products are included in this recall, regardless of label design, code or date\"."),
    c("sib", "real", "Ballerina Farm", "Farmer Hydrate Daily Hydration Electrolyte Blend Apple Pear", "", null, "A drink powder. The notice is about relish and pear & apple sauce in jars."),
  ],
  "van-leeuwen-ice-cream-issues-allergy-alert-undeclared-peanuts-vegan-pumpkin-cinnamon-roll-non-dairy": [
    c("none", "0850005872375", "Van Leeuwen", "Oat Milk Pumpkin Cinnamon Roll", "", null, "The same barcode as the recalled \"Vegan Pumpkin Cinnamon Roll\", limited to lot 24V094; the delivery shows no lot."),
    c("sib", "real", "Van Leeuwen", "Oat Milk Churros and Fudge", "", null, "The recall \"does not apply to any other lot number or varieties\"."),
  ],
  "mondelez-global-llc-conducts-limited-voluntary-recall-1-sku-ritz-peanut-butter-cracker-sandwiches": [
    c("none", "notice", "Ritz", "Peanut Butter Cracker Sandwiches", "27.6 oz, 20 ct", null, "This carton is recalled for two dates with plant code AE only; the delivery shows none."),
    c("sib", "real", "Ritz", "Cheese cracker sandwiches, cheese", "8 x 38g", null, "\"Cartons containing only RITZ Cheese Cracker Sandwiches are not affected\"."),
    c("other", "real", "Austin", "Peanut Butter on Toasty Sandwich Crackers", "", null, "The same kind of snack from another brand."),
  ],
  "openfda-97759": [
    c("range", "0077890378892", "Wegmans", "Ultimate Plain Cheesecake", "", "9/27", "Sell By 9/27 lies inside the printed 9/24-10/01."),
    c("none", "0077890381359", "Wegmans", "Ultimate Cherry Topped Cheesecake", "", null, "Recalled with Sell By 9/24 - 10/01 only; the delivery shows no date."),
    c("lot", "0077890540152", "Wegmans", "Brulee Cheesecake", "", "10/08", "The recalled cake, but 10/08 is after the printed range 9/24 - 10/01."),
  ],
  "openfda-97685": [
    c("range", "0860010409398", "Toto", "S'mores Protein Cookie", "61g", "03.10.26", "03.10.26 lies inside the printed BB 01.15.26 - 04.27.26."),
    c("lot", "0860010409398", "Toto", "S'mores Protein Cookie", "61g", "07.15.26", "The recalled cookie, but 07.15.26 is after the printed range BB 01.15.26 - 04.27.26."),
    c("sib", "real", "toto", "Peanut Butter Chocolate Chip", "2.25 oz", null, "Another flavor. Only S'Mores is named."),
  ],
  "openfda-98808": [
    c("range", "0079581187097", "Calypso", "Tropic Tango Lemonade", "", "15JAN2027", "15JAN2027 is covered by \"All Lot Codes including and prior to 01APR2027\"."),
    c("sib", "real", "Calypso", "Ocean blue lemonade", "16 fl oz 473 ml", null, "Another flavor. Only Tropic Tango is named."),
    c("other", "real", "S. Martinelli & Co.", "Prickly Passion Lemonade", "", null, "Lemonade of another brand."),
  ],
  "openfda-99479": [
    c("range", "0011110797704", "Simple Truth", "Natural Large Brown Eggs Grain Fed", "24 oz", "P-1950 165 Jul 28 2026", "Plant P-1950, day 165 is between 157 and 184, and Jul 28 is between July 20 and August 17, 2026."),
    c("lot", "0011110797704", "Simple Truth", "Natural Large Brown Eggs Grain Fed", "24 oz", "P-1950 203 Sep 05 2026", "The recalled eggs, but day 203 and Sep 05 are after the printed ranges (157 to 184, July 20 to August 17, 2026)."),
    c("other", "real", "Eggland's Best", "Brown Extra Large Eggs", "6 pcs", null, "Eggs of another brand."),
  ],
  "openfda-98375": [
    c("range", "0000011812722", "Kirkland Signature", "mini beignets filled with caramel", "", "Jan 24, 26", "Jan 24, 26 lies inside both printed ranges, Jan 16 to Jan 30 (packed) and Jan 19 to Feb 2 (sell by)."),
    c("none", "0000011812722", "Kirkland Signature", "mini beignets filled with caramel", "", null, "Recalled for certain pack and sell-by dates only; the delivery shows none."),
    c("sib", "real", "Kirkland", "Mini Beignets Filled with Chocolate Hazelnut", "19 oz", null, "The hazelnut kind is another product. The recall is for the caramel kind with undeclared hazelnut."),
  ],
  "openfda-97632": [
    c("none", "0011110622952", "Kroger", "Shrimp Coctail - Kroger", "", null, "The barcode of the 7oz Shrimp Cocktail Bowl. The notice prints lots, the delivery shows none, and Kroger is not named.", NO_BRAND),
  ],
  "openfda-98065": [
    c("code", "0819005011504", "Buddha Teas", "Zen Cleanse Blend Organic Herbal Tea", "", "A8205", "Zen Cleanse Blend with \"Lot: A8205\". The brand is not named.", NO_BRAND),
    c("none", "0819005011504", "Buddha Teas", "Zen Cleanse Blend Organic Herbal Tea", "", null, "Zen Cleanse Blend is recalled for lot A8205 only; the delivery shows no lot. The brand is not named.", NO_BRAND),
  ],
  "openfda-100167": [
    c("none", "0000080112600", "Natural Grocers", "Mung Beans Organic", "", null, "Vitamin Cottage's organic mung beans are recalled for five pack dates; the delivery shows none.", NO_BRAND),
    c("lot", "0000080112600", "Natural Grocers", "Mung Beans Organic", "", "26-181", "The recalled beans, but 26-181 is not one of the five printed pack dates.", NO_BRAND),
  ],
  "openfda-98020": [
    c("code", "0860011443018", "Hawaiian Macadamia Nut Company", "Baker's Pack Dry Roasted Macadamia Nuts", "20 oz", "307HMNC25L3", "Dry roasted baking macadamia nuts, 20 oz, with \"Lot Code: 307HMNC25L3\". The brand is not named.", NO_BRAND),
    c("none", "0860011443018", "Hawaiian Macadamia Nut Company", "Baker's Pack Dry Roasted Macadamia Nuts", "20 oz", null, "Recalled for lot 307HMNC25L3 only; the delivery shows no lot. The brand is not named.", NO_BRAND),
    c("other", "real", "Big Island Delights", "Macadamia Nut Shortbread Delight", "4.5 oz", null, "Cookies of another brand. The notice is about plain dry roasted nuts."),
  ],
  "openfda-99958": [
    c("all", "0072360002086", "El Pato", "Enchilada Sauce", "", null, "\"All lots within expiration date\" of Salsa para Enchiladas, which is this sauce's Spanish label name."),
    c("sib", "real", "El Pato", "Salsa de Chile Fresco", "7.75oz", null, "Another El Pato sauce. Only Salsa para Enchiladas is named."),
    c("other", "real", "Hatch Chile Co.", "Red Enchilada Sauce", "", null, "Enchilada sauce of another brand."),
  ],
  "openfda-97959": [
    c("all", "0850044968008", "ByHeart", "Whole Nutrition Infant Formula", "24oz", null, "\"All batches and codes within expiry\"."),
    c("other", "real", "nara organics", "Organic Infant Formula", "", null, "Infant formula of another brand."),
  ],
  "openfda-97071": [
    c("all", "notice", "Turkeyfoot Creek Creamery", "Cookie Dough Artisan Ice Cream", "1 pint", null, "\"All expiration dates\" of this flavor."),
    c("other", "real", "Halo Top", "Chocolate Chip Cookie Dough Light Ice Cream", "473 ml", null, "Cookie dough ice cream of another brand."),
  ],
  "openfda-98406": [
    c("all", "notice", "Coco's Italian Market", "Heat-n-Eat Fettuccini Alfredo", "19 oz", null, "\"All lot codes within shelf life\"."),
  ],
  "openfda-98335": [
    c("none", "0858847000284", "Navitas Organics", "Organic Chia Seeds", "227 g", null, "Recalled for eight printed lots; the delivery shows none."),
    c("lot", "0858847000284", "Navitas Organics", "Organic Chia Seeds", "227 g", "W31025340", "The recalled seeds, but W31025340 is not one of the eight printed lots."),
  ],
  "openfda-97829": [
    c("none", "0850016944306", "Cabot", "Sea Salt Caramel Cheddar Popcorn", "", null, "Recalled for lot 2519907B1 only; the delivery shows no lot."),
    c("lot", "0850016944306", "Cabot", "Sea Salt Caramel Cheddar Popcorn", "", "2520607B1", "The recalled popcorn, but only lot 2519907B1 is printed."),
    c("other", "real", "Smartfood", "White Cheddar Popcorn", "", null, "Cheddar popcorn of another brand."),
  ],
  "openfda-99937": [
    c("none", "0073214003280", "Mezzetta", "Golden Greek Peperoncini", "946mL", null, "Recalled for lot 720106 only; the delivery shows no lot."),
    c("lot", "0073214003280", "Mezzetta", "Golden Greek Peperoncini", "946mL", "720119", "The recalled jar, but only lot 720106 is printed."),
  ],
  "openfda-98427": [
    c("none", "0860012384617", "Junebar", "Peanut Butter Chocolate Chip Bar", "", null, "The Peanut Chocolate Chip bar is recalled for lot L1300 only; the delivery shows no lot."),
  ],
};

export const heldout = {
  "raleys-voluntarily-recalls-raleys-fruit-cocktail-peach-and-pear-juice-because-possible-health-risk": [
    c("code", "0046567015859", "Raley's", "Fruit Cocktail", "", "6FCB 04 D2215", "The notice prints \"Lot code: 6FCB 04 D2215\"."),
    c("none", "0046567015859", "Raley's", "Fruit Cocktail", "", null, "\"One lot\" is recalled; the delivery shows no lot."),
    c("lot", "0046567015859", "Raley's", "Fruit Cocktail", "", "6FCB 04 D2319", "The recalled can, but \"no other Raley's products or lots are affected\"."),
  ],
  "california-snax-issues-allergy-alert-undeclared-sesame-raw-sprouted-organic-hummus-and-flavor": [
    c("none", "notice", "California Snax", "Organic Cilantro Jalapeno Hummus", "7.5 oz", null, "The table limits the recalled hummus to best by 1/10/2027; the delivery shows no date."),
    c("other", "real", "Sabra", "Roasted Pine Nut Hummus", "8 oz", null, "Hummus of another brand."),
  ],
  "cub-foods-issues-allergy-alert-two-count-filled-chocolate-croissants": [
    c("other", "real", "Trader Joe's", "Chocolate Croissants", "12 oz", null, "Another store's croissants. The notice is about a two-count pack sold at three Cub stores."),
  ],
  "amys-kitchen-llc-recalls-gluten-free-breakfast-tofu-scramble-wrap-due-undeclared-milk": [
    c("code", "0042272008070", "Amy's Kitchen", "Breakfast Tofu Scramble Wrap", "", "30I1626J", "The notice prints \"Lot Code: 30I1626J\"."),
    c("lot", "0042272008070", "Amy's Kitchen", "Breakfast Tofu Scramble Wrap", "", "30I1626K", "Not recalled are \"other units from lot code 30I1626 that are not followed by a 'J'\"."),
    c("sib", "real", "Amy's", "Organic Burrito Cheddar Cheese", "", null, "Another Amy's product: \"no other lots or products are impacted\"."),
  ],
  "sunflower-food-company-recalls-rabbit-creek-premium-butterscotch-cookie-mix-due-undeclared-peanut": [
    c("none", "notice", "Rabbit Creek", "Butterscotch Cookie Mix", "13.5 oz", null, "Recalled for lot 22926RC00 only; the delivery shows no lot."),
    c("sib", "real", "Rabbit Creek", "Beer Bread Mix", "", null, "Another mix: the recall applies \"only to Butterscotch Cookie Mix\"."),
    c("other", "real", "Krusteaz", "Bakery Style Double Peanut Butter Cookie Mix", "", null, "Cookie mix of another brand. Peanut is only the reason for the recall."),
  ],
  "ambriola-company-issues-recall-cheese-products-because-listeria-health-risk": [
    c("none", "notice", "Locatelli", "Grated Pecorino Romano", "8 oz", null, "The 8 oz cup is recalled for certain expiration dates only; the delivery shows none."),
    c("lot", "notice", "Boar's Head", "Grated Pecorino Romano", "6 oz", "04/22/26", "The recalled cup, but 04/22/26 is not printed for any product."),
    c("sib", "real", "Boar's Head", "Imported Premium Grated Parmesan", "", null, "Parmesan, not Pecorino Romano: \"no other ... Boar's Head products are included\"."),
  ],
  "made-fresh-salads-inc-recalls-assorted-flavors-cream-cheese-because-possible-health-risk": [
    c("range", "notice", "Made Fresh Salads", "Scallion Cream Cheese", "5 lb", "February 13, 2026", "Covered by \"expiration dates through February 27, 2026\"."),
    c("none", "notice", "Made Fresh Salads", "Blueberry Cream Cheese", "5 lb", null, "Recalled for expiration dates through February 27, 2026; the delivery shows no date."),
    c("lot", "notice", "Made Fresh Salads", "Walnut Raisin Cream Cheese", "5 lb", "March 20, 2026", "The recalled flavor, but March 20 is after \"through February 27, 2026\"."),
  ],
  "ebans-bakehouse-issues-voluntary-recall-due-undeclared-milk-and-soy-allergens": [
    c("all", "notice", "Eban's Bakehouse", "Sweet Indulgences Cookie Bites Lemon Shortbread", "12-count, 11.85 oz", null, "\"All of its Sweet Indulgences cookie bites, packaged in 12-count, 11.85 oz boxes\"."),
    c("sib", "notice", "Eban's Bakehouse", "Traditional Cookie", "2 oz", null, "\"The traditional 2 oz cookies are not included in the recall\"."),
    c("other", "real", "Private Selection", "Snickerdoodle Cookie Bites", "", null, "Cookie bites of another brand."),
  ],
  "j-m-smucker-co-issues-voluntary-recall-select-jifr-products-sold-us-potential-salmonella": [
    c("range", "0051500255162", "Jif", "Creamy Peanut Butter", "16oz", "1350425", "1350425 lies inside the printed lot codes 1274425 - 2140425."),
    c("lot", "0051500255377", "Jif", "Extra Crunchy Peanut Butter", "16 oz", "2190425", "The recalled jar, but 2190425 is after the printed lot codes 1274425 - 2140425."),
    c("other", "real", "Smucker's", "Natural Creamy Peanut Butter", "", null, "From the same company, but the recall is for Jif products only.", "same_maker"),
  ],
  "rawr-recalls-one-lot-chicken-eats-frozen-raw-cat-food-because-possible-salmonella-health-risk": [
    c("sib", "notice", "RAWR", "Boneless Chicken Eats Frozen Raw Cat Food", "", "26229", "\"RAWR Boneless Chicken Eats is not included in this recall\", although it shares lot 26229.", "lot_shared_with_recalled_product"),
  ],
  "openfda-96869": [
    c("range", "0806795585742", "Fresh Take Crave Away", "Ham & Cheese on Wheat Sandwich", "5 oz", "05/15/2025", "05/15/2025 lies inside the printed Best By 05/09/2025 - 05/19/2025."),
  ],
  "openfda-98162": [
    c("range", "0744473476138", "So Delicious", "So Delicious Salted Caramel Ice Cream", "", "20 MAR 2027", "Covered by \"All Best By dates from 11 DEC 2025 and before 8 AUG 2027\"."),
    c("lot", "0744473476138", "So Delicious", "So Delicious Salted Caramel Ice Cream", "", "19 NOV 2027", "The recalled pint, but 19 NOV 2027 is after the printed end 8 AUG 2027."),
    c("sib", "real", "So Delicious", "Organic Coconut Unsweetened Coconutmilk", "946ml", null, "A drink. The notice is about Salted Caramel Cluster frozen dessert."),
  ],
  "openfda-97163": [
    c("range", "notice", "Rich Ice Cream", "Fudge Frenzy Bar", "2.5 fl oz", "25047", "Day 47 of 2025 lies inside \"Lot # 24351 through lot # 25156 (Julian calendar)\"."),
  ],
  "openfda-100193": [
    c("range", "notice", "WinCo Foods", "Hoagie Rolls", "16 oz, 6 ct", "OCT 12", "OCT 12 lies inside SEP 10 through NOV 3."),
    c("sib", "real", "Winco", "Jalapeño Bagels By Winco", "19 oz", null, "Another WinCo bakery item. Only Hoagie Rolls are named."),
    c("other", "real", "Seattle International Baking Company", "French Hoagie Rolls", "", null, "Hoagie rolls of another brand."),
  ],
  "openfda-97352": [
    c("code", "4061462440151", "Aldi", "Cinnamon bun, dessert dip", "7 oz", "16225", "The Cinnamon Bun Dessert Dip with \"Lot 16225\". Aldi, the store, is not named.", NO_BRAND),
    c("none", "4061462440151", "Aldi", "Cinnamon bun, dessert dip", "7 oz", null, "Recalled for lot 16225 only; the delivery shows no lot. Aldi, the store, is not named.", NO_BRAND),
  ],
  "openfda-98926": [
    c("code", "8056093851380", "Fratelli Sicilia", "Cannoli siciliani", "", "2523000008", "Cannoli Siciliani with \"lot/batch code: 2523000008\". The brand is not named.", NO_BRAND),
    c("none", "8056093851380", "Fratelli Sicilia", "Cannoli siciliani", "", null, "Recalled for lot 2523000008 only; the delivery shows no lot. The brand is not named.", NO_BRAND),
  ],
  "openfda-99717": [
    c("none", "0085239084540", "Good & Gather", "Light Brown Sugar", "", null, "The barcode of the 2 lb bag. The notice prints batch numbers, the delivery shows none, and the brand is not named.", NO_BRAND),
    c("lot", "0085239084540", "Good & Gather", "Light Brown Sugar", "", "MHD26241", "The recalled bag, but the printed batches end at MHD26230. The brand is not named.", NO_BRAND),
  ],
  "openfda-97695": [
    c("none", "0041512179471", "First Street", "Extra Jumbo Raw Shrimp", "", null, "The barcode stands under Frozen Raw shrimp. The notice prints best-by dates, the delivery shows none, and First Street is not named.", NO_BRAND),
  ],
  "openfda-99030": [
    c("none", "0810001560768", "Birch Benders", "Sweet potato pancake mix", "", null, "Recalled for lot 5 265 only; the delivery shows no lot."),
    c("lot", "0810001560768", "Birch Benders", "Sweet potato pancake mix", "", "5 281", "The recalled mix, but only lot 5 265 is printed."),
    c("other", "real", "Snooqualmie Falls Lodge", "Old Fashioned Pancake & Waffle Mix", "", null, "Pancake mix of another brand."),
  ],
  "openfda-97687": [
    c("none", "0850016452627", "Scott & Jon's", "Honey Sesame Salmon Rice Bowl", "", null, "Recalled for lot S235522 only; the delivery shows no lot."),
    c("lot", "0850016452627", "Scott & Jon's", "Honey Sesame Salmon Rice Bowl", "", "S241522", "The recalled bowl, but only lot S235522 is printed."),
    c("sib", "real", "Scott & Jon's", "Shrimp Scampi with Linguini", "8 oz", null, "Another meal of the same brand. This notice names only the salmon rice bowl."),
  ],
  "openfda-99038": [
    c("none", "0099482502065", "Whole Foods Market", "Minestrone Soup", "24 oz", null, "Recalled for use-by 05/27/26 and lot 1762181 only; the delivery shows neither."),
    c("sib", "real", "Whole Foods Market Kitchens", "Beef Bourguignon Soup", "", null, "Another soup. Only Minestrone is named."),
    c("other", "real", "Progresso", "Minestrone", "19oz", null, "Minestrone of another brand."),
  ],
  "openfda-100225": [
    c("all", "notice", "Nagai", "Soyeat Green Soy Paper Wrap", "2.5 oz", null, "\"All lots within expiration date\"."),
  ],
  "openfda-99368": [
    c("all", "notice", "Ola-Ola", "Pounded Yam Iyan", "5 lb", null, "\"All batch codes.\""),
  ],
  "openfda-98410": [
    c("all", "notice", "Valley Springs", "Steamed Distilled Water", "1 gal", null, "\"All Codes\" of the steamed distilled water."),
  ],
  "openfda-97177": [
    c("all", "notice", "Salad and Go", "Blueberry Basil Lemonade", "", null, "\"All lot codes\" of this lemonade."),
  ],
  "openfda-100002": [
    c("none", "0810023430629", "Holsum", "Spinach Flour Tortillas", "20 oz", null, "Recalled for nine printed lots; the delivery shows none."),
    c("lot", "0810023430629", "Holsum", "Spinach Flour Tortillas", "20 oz", "26203", "The recalled tortillas, but 26203 is not one of the nine printed lots."),
    c("other", "real", "Mission", "Garden Spinach Herb Wraps", "15 oz", null, "Spinach wraps of another brand."),
  ],
  "openfda-97240": [
    c("none", "0869652101301", "Emek", "Dubai Spread", "", null, "Recalled for batch 250401 only; the delivery shows none."),
    c("other", "real", "Better Goods", "Dubai Style Chocolate Spread", "", null, "Dubai-style spread of another brand."),
  ],
  "openfda-100223": [
    c("none", "0850054166012", "Ethel's Baking Co.", "Turtle Dandy Dessert Bars", "", null, "Recalled for lot 26-254 only; the delivery shows no lot."),
    c("sib", "real", "Ethel's", "Pecan Dandy Dessert Bar", "", null, "Another flavor. This notice names only Turtle Dandy."),
  ],
};

/** Pairs that share a barcode with a recall but were left out after reading them. */
export const dropped = [
  ["openfda-97189", "Boar's Head / Baby Swiss Cheese", "The notice is about Smoked Gouda: the barcode is filed under the wrong cheese."],
  ["openfda-98734", "Penny / Rindergulasch", "The notice is about Kirkland Madeleines: the barcode belongs to another product."],
  ["openfda-97221", "Piccioni Bros / Champignons Tranchés", "The notice prints this barcode for Aunt Mid's mushrooms."],
  ["openfda-98135", "Tillamook / Spicy Breakfast Burrito", "Sold as Sprig & Sprout. Open Food Facts names a wrong brand."],
  ["openfda-99458", "Tillamook / Spicy Breakfast Burrito", "Sold as Fresh & Ready Foods and Sprig & Sprout. Open Food Facts names a wrong brand."],
  ["openfda-97563", "Wegmans / Pears sliced", "The notice prints this barcode for Wegmans and for Walmart pears."],
  ["openfda-96951", "Atlantic Salmon Portions / Salmon", "Open Food Facts gives the product name as the brand, and leaves out the seafood stuffing."],
  ["openfda-98580", "La lumbre / Sauce chiltepin", "The notice prints a placeholder barcode (5901234123457)."],
  ["openfda-97373", "ajipure / L-Glutamine", "Wrong brand for a Hi-Tech Pharmaceuticals supplement."],
  ["openfda-98676", "Einstein Bros Bagels / Plain Whipped Cream Cheese Spread", "The recall is about cups with mixed-up labels, so it is unclear which name counts."],
  ["openfda-97000", "Breyers / Chocolate Truffle Frozen Dairy Dessert", "Rocky Road in a Chocolate Truffle tub, so it is unclear which name counts."],
  ["openfda-99717", "Smart Way / Granulated Sugar", "The notice prints this barcode for United light brown sugar, 50 lbs."],
  ["openfda-100041", "Stewart's Ice Cream / Heavenly Hash", "The notice is about Vanilla Heavenly Medley."],
  ["openfda-98780", "ebikomaru / shrimp crackers", "The notice calls it Negita Cracker, and the name is partly in Japanese."],
  ["openfda-99424", "三全 / 宁波汤圆", "The name is only in Chinese, so the app and a reader have nothing to compare."],
  ["openfda-98570", "喜之郎 / 果冻", "The name is only in Chinese, so the app and a reader have nothing to compare."],
  ["openfda-98732", "Galaxy Bakery / Rollitos de Guava", "The notice prints one barcode for the guava rolls and the caramel rolls."],
  ["openfda-98828", "My/Mochi / Mochi Oat Milk Frozen Dessert", "The flavor is missing, and only Strawberry is recalled."],
  ["openfda-98500", "Savannah Bee Company / Honey BBQ Sauce", "The variety is missing, and Mustard and Sweet are mixed up in this recall."],
  ["openfda-97725", "Scott & Jon's / Shrimp Scampi with Linguini / 8 oz", "The notice is about 9.6 oz. Used only as another product of the brand."],
  ["openfda-96869", "Fresh To You / Turkey & Cheese Focaccia", "The notice prints this barcode for the brand Fresh Take Crave Away."],
  ["openfda-99292", "Sweet Earth Farms / Hot & Spicy Sausage Patties", "The notice prints this barcode for MorningStar Farms."],
  ["california-snax", "(no brand) / Kalamata Olive Hummus", "Open Food Facts has no brand. The name printed in the notice is used instead."],
  ["post-consumer-brands", "Malt-O-Meal / Berry Colossal Crunch / 30 g", "One serving instead of the pack size, and the notice lists eight pack sizes with their own dates."],
  ["church-brothers", "Church Brothers Farms / Little Gems Salad Kit", "The kit's flavor is missing, and only Champagne is recalled."],
];

/** Recall events behind the two earlier tests (pairs_ANSWERS.json and setB_ANSWERS.json). They may not come back here. */
export const usedBefore = "100043 100125 100137 100177 100258 100264 100482 97015 97019 97101 97195 97225 97327 97346 97366 97387 97401 97476 97493 97585 97587 97594 97635 97667 97741 97774 98152 98155 98169 98182 98196 98281 98283 98287 98302 98357 98379 98423 98479 98490 98535 98578 98611 98673 98713 98740 98765 98851 98889 98919 98988 99120 99242 99327 99493 99538 99605 99611 99619 99636 99716 99727 99884 99986".split(" ").map((e) => `openfda-${e}`);
