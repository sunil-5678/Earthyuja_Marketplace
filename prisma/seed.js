const { PrismaClient } = require("@prisma/client");
const { hash } = require("bcryptjs");

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("The demo seed is disabled in production.");
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 12) {
    throw new Error("Set SEED_PASSWORD to a local demo password of at least 12 characters before seeding.");
  }

  const passwordHash = await hash(password, 12);
  const greenFork = await prisma.restaurant.upsert({
    where: { id: "seed-greenfork" },
    update: {},
    create: { id: "seed-greenfork", name: "Green Fork Kitchen", kitchens: { create: [{ id: "seed-breakfast", name: "Breakfast kitchen" }, { id: "seed-lunch", name: "Lunch kitchen" }, { id: "seed-dinner", name: "Dinner kitchen" }] } },
    include: { kitchens: true }
  });
  const urbanPlate = await prisma.restaurant.upsert({
    where: { id: "seed-urbanplate" },
    update: {},
    create: { id: "seed-urbanplate", name: "Urban Plate", kitchens: { create: [{ id: "seed-main", name: "Main kitchen" }, { id: "seed-prep", name: "Prep kitchen" }] } },
    include: { kitchens: true }
  });
  const greenForkBranch = await prisma.branch.upsert({
    where: { id: "seed-greenfork-main-branch" },
    update: { name: "Main Branch", isDefault: true },
    create: { id: "seed-greenfork-main-branch", name: "Main Branch", isDefault: true, restaurantId: greenFork.id }
  });
  const urbanPlateBranch = await prisma.branch.upsert({
    where: { id: "seed-urbanplate-main-branch" },
    update: { name: "Main Branch", isDefault: true },
    create: { id: "seed-urbanplate-main-branch", name: "Main Branch", isDefault: true, restaurantId: urbanPlate.id }
  });
  await Promise.all([
    prisma.kitchen.upsert({
      where: { id: "seed-meal" },
      update: { branchId: greenForkBranch.id },
      create: { id: "seed-meal", name: "Meal", restaurantId: greenFork.id, branchId: greenForkBranch.id }
    }),
    prisma.kitchen.updateMany({ where: { restaurantId: greenFork.id }, data: { branchId: greenForkBranch.id } }),
    prisma.kitchen.updateMany({ where: { restaurantId: urbanPlate.id }, data: { branchId: urbanPlateBranch.id } })
  ]);
  const vendorRows = await Promise.all([
    ["seed-freshfields", "Fresh Fields Co."],
    ["seed-harvestlane", "Harvest Lane Produce"],
    ["seed-earthbasket", "Earth Basket Supply"]
  ].map(([id, name]) => prisma.vendor.upsert({ where: { id }, update: {}, create: { id, name } })));
  const vendors = Object.fromEntries(vendorRows.map(item => [item.id, item]));

  const products = [
    ["potato", "Potato", "kg", "🥔", "Year-round"],
    ["cucumber", "Cucumber", "kg", "🥒", "In season"],
    ["tomato", "Tomato", "kg", "🍅", "In season"],
    ["onion", "Red onion", "kg", "🧅", "Year-round"],
    ["spinach", "Spinach", "bunch", "🥬", "In season"],
    ["carrot", "Carrot", "kg", "🥕", "In season"],
    ["cauliflower", "Cauliflower", "piece", "🥦", "In season"],
    ["bellpepper", "Bell pepper", "kg", "🫑", "Year-round"]
  ];
  const categoriesByName = {};
  for (const name of ["Roots", "Greens", "Fruit vegetables"]) {
    categoriesByName[name] = await prisma.productCategory.upsert({
      where: { name },
      update: {},
      create: { name }
    });
  }
  for (const [id, name, unit, emoji, season] of products) {
    const categoryName = ["potato", "onion", "carrot"].includes(id)
      ? "Roots"
      : id === "spinach" ? "Greens" : "Fruit vegetables";
    await prisma.product.upsert({
      where: { id },
      update: { name, unit, emoji, season, active: true, categoryId: categoriesByName[categoryName].id },
      create: { id, name, unit, emoji, season, categoryId: categoriesByName[categoryName].id }
    });
  }
  const productPrices = new Map();
  for (const [index, [productId]] of products.entries()) {
    const price = 30 + index * 10;
    productPrices.set(productId, price);
    for (const vendor of [vendors["seed-freshfields"], vendors["seed-earthbasket"]]) {
      await prisma.vendorProduct.upsert({
        where: { vendorId_productId: { vendorId: vendor.id, productId } },
        update: { price, active: true },
        create: { vendorId: vendor.id, productId, price, active: true }
      });
    }
  }
  for (const branch of [greenForkBranch, urbanPlateBranch]) {
    const existingRule = await prisma.priceRule.findFirst({
      where: { branchId: branch.id, categoryId: null, productId: null }
    });
    const ruleData = {
      branchId: branch.id,
      categoryId: null,
      productId: null,
      marginType: "FIXED",
      marginValue: 10,
      discountType: "FIXED",
      discountValue: 2
    };
    if (existingRule) {
      await prisma.priceRule.update({ where: { id: existingRule.id }, data: ruleData });
    } else {
      await prisma.priceRule.create({ data: ruleData });
    }
  }
  const productSnapshots = Object.fromEntries(products.map(([id, name, unit, emoji]) => [id, { productName: name, productUnit: unit, productEmoji: emoji }]));

  const assignments = [
    { id: "seed-assignment-greenfork", restaurantId: greenFork.id, branchId: greenForkBranch.id, vendorId: vendors["seed-freshfields"].id },
    { id: "seed-assignment-urbanplate-prep", restaurantId: urbanPlate.id, branchId: urbanPlateBranch.id, kitchenId: "seed-prep", vendorId: vendors["seed-earthbasket"].id }
  ];
  for (const assignment of assignments) {
    await prisma.vendorAssignment.upsert({ where: { id: assignment.id }, update: assignment, create: assignment });
  }

  const users = [
    { id: "seed-admin", email: "admin@fieldwork.local", name: "Alex Morgan", role: "ADMIN" },
    { id: "seed-restaurant", email: "restaurant@fieldwork.local", name: "Green Fork Owner", role: "RESTAURANT_OWNER", restaurantId: greenFork.id },
    { id: "seed-urbanplate-owner", email: "urbanplate@fieldwork.local", name: "Urban Plate Owner", role: "RESTAURANT_OWNER", restaurantId: urbanPlate.id },
    { id: "seed-vendor-fresh", email: "freshfields@fieldwork.local", name: "Fresh Fields Team", role: "VENDOR", vendorId: vendors["seed-freshfields"].id },
    { id: "seed-vendor-harvest", email: "harvestlane@fieldwork.local", name: "Harvest Lane Team", role: "VENDOR", vendorId: vendors["seed-harvestlane"].id },
    { id: "seed-vendor-earth", email: "earthbasket@fieldwork.local", name: "Earth Basket Team", role: "VENDOR", vendorId: vendors["seed-earthbasket"].id }
  ];
  for (const user of users) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: { name: user.name, role: user.role, restaurantId: user.restaurantId, vendorId: user.vendorId, passwordHash },
      create: { ...user, passwordHash }
    });
  }

  const restaurantUser = await prisma.user.findUniqueOrThrow({ where: { email: "restaurant@fieldwork.local" } });
  const urbanPlateUser = await prisma.user.findUniqueOrThrow({ where: { email: "urbanplate@fieldwork.local" } });
  const orderSeeds = [
    {
      reference: "VG-2048", restaurantId: greenFork.id, branchId: greenForkBranch.id, kitchenId: "seed-breakfast", createdById: restaurantUser.id,
      status: "AVAILABILITY_REPORTED", items: [
        { productId: "potato", quantity: 8, note: "Peeled", vendorId: vendors["seed-freshfields"].id, availability: "AVAILABLE" },
        { productId: "cucumber", quantity: 3, vendorId: vendors["seed-freshfields"].id, availability: "UNAVAILABLE", unavailableNote: "Out of stock today" },
        { productId: "tomato", quantity: 5, vendorId: vendors["seed-freshfields"].id, availability: "AVAILABLE" }
      ]
    },
    {
      reference: "VG-2047", restaurantId: greenFork.id, branchId: greenForkBranch.id, kitchenId: "seed-lunch", createdById: restaurantUser.id,
      status: "ASSIGNED", items: [
        { productId: "potato", quantity: 5, vendorId: vendors["seed-freshfields"].id, availability: "AVAILABLE" },
        { productId: "spinach", quantity: 4, note: "Washed", vendorId: vendors["seed-freshfields"].id, availability: "AVAILABLE" },
        { productId: "onion", quantity: 2, vendorId: vendors["seed-freshfields"].id, availability: "AVAILABLE" }
      ]
    },
    {
      reference: "VG-2046", restaurantId: urbanPlate.id, branchId: urbanPlateBranch.id, kitchenId: "seed-main", createdById: urbanPlateUser.id,
      status: "PENDING_ASSIGNMENT", items: [
        { productId: "carrot", quantity: 6 },
        { productId: "cauliflower", quantity: 3 }
      ]
    },
    {
      reference: "VG-2045", restaurantId: greenFork.id, branchId: greenForkBranch.id, kitchenId: "seed-dinner", createdById: restaurantUser.id,
      status: "CLOSED", items: [
        { productId: "tomato", quantity: 4, vendorId: vendors["seed-freshfields"].id, availability: "AVAILABLE" },
        { productId: "bellpepper", quantity: 2, vendorId: vendors["seed-freshfields"].id, availability: "AVAILABLE" }
      ]
    }
  ];
  for (const order of orderSeeds) {
    const existing = await prisma.order.findUnique({ where: { reference: order.reference } });
    if (!existing) {
      await prisma.order.create({
        data: {
          reference: order.reference,
          restaurantId: order.restaurantId,
          branchId: order.branchId,
          kitchenId: order.kitchenId,
          createdById: order.createdById,
          status: order.status,
          assignedVendorId: order.items.every(item => item.vendorId === order.items[0].vendorId) ? order.items[0].vendorId || null : null,
          items: { create: order.items.map(item => ({
            ...productSnapshots[item.productId],
            ...item,
            ...(item.vendorId ? {
              vendorPrice: productPrices.get(item.productId),
              marginType: "FIXED",
              marginValue: 10,
              discountType: "FIXED",
              discountValue: 2,
              unitPrice: productPrices.get(item.productId) + 8
            } : {}),
            availability: item.availability || "UNREVIEWED"
          })) }
        }
      });
    }
  }
  console.log("Seeded demo accounts. The configured SEED_PASSWORD is shared across local demo accounts.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
