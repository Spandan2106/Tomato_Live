export interface CreateOrderItemInput {
  name: string;
  quantity: number;
  capacityUnits: number;
}

export interface CreateOrderInput {
  deliveryLatitude: number;
  deliveryLongitude: number;
  items: CreateOrderItemInput[];
}

export interface GetOrderResponse {
  success: boolean;
  data: {
    id: string;
    status: string;
    requiredCapacity: number;
    totalAmount: number | null;
    deliveryLatitude: number;
    deliveryLongitude: number;
    createdAt: string;
    items: {
      name: string;
      quantity: number;
      capacityUnits: number;
      menuItemId: string | null;
      unitPrice: number | null;
      lineTotal: number | null;
    }[];
  };
}
