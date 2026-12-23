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
    deliveryLongitude: number;
    createdAt: string;
    items: {
      name: string;
      quantity: number;
      capacityUnits: number;
    }[];
  };
}