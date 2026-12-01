export const restaurantRoles = ["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"];

export function isRestaurantRole(role) {
  return restaurantRoles.includes(role);
}

export function canSeeRestaurantPrices(role) {
  return ["ADMIN", "RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER"].includes(role);
}
