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
      capacityUnits: number;
    }[];
  };
}