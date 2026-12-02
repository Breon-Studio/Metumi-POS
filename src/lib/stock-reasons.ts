/** Plain-English names for stock movement reasons (movement_reason enum). */
export const REASON: Record<string, string> = {
  opening: "Opening", receive: "Received", sale: "Till sale", sale_void: "Sale voided", web_order: "Web order",
  web_order_cancel: "Web order cancelled", adjustment: "Adjustment", count: "Stock take", transfer_in: "Transfer in",
  transfer_out: "Transfer out", return: "Customer return", damage: "Damaged", expired: "Expired",
};
