BEGIN;

CREATE TABLE IF NOT EXISTS menu_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
    -- Abstract dispatch capacity units per item, not weight or currency.
    capacity_units NUMERIC(12, 3) NOT NULL CHECK (capacity_units > 0),
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS total_amount NUMERIC(14, 2)
    CHECK (total_amount >= 0);
ALTER TABLE order_items
    ADD COLUMN IF NOT EXISTS menu_item_id UUID REFERENCES menu_items(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS unit_price NUMERIC(10, 2) CHECK (unit_price >= 0),
    ADD COLUMN IF NOT EXISTS line_total NUMERIC(14, 2) CHECK (line_total >= 0);

-- Historical orders have no recorded prices. Leave their prices NULL.
INSERT INTO menu_items (name, description, price, capacity_units) VALUES
    ('Veg Burger', 'Vegetable patty burger', 99, 2),
    ('Paneer Wrap', 'Paneer and vegetable wrap', 129, 2),
    ('French Fries', 'Salted potato fries', 79, 1),
    ('Cold Coffee', 'Chilled coffee', 89, 1),
    ('Margherita Pizza', 'Tomato and mozzarella pizza', 179, 3),
    ('Veg Sandwich', 'Vegetable sandwich', 89, 2),
    ('Masala Dosa', 'Dosa with spiced potato filling', 119, 2),
    ('Chilli Paneer', 'Paneer with chilli sauce', 159, 3)
ON CONFLICT (name) DO NOTHING;

COMMIT;
