ALTER TABLE dispatch_outbox
DROP CONSTRAINT IF EXISTS dispatch_outbox_event_type_check;

ALTER TABLE dispatch_outbox
ADD CONSTRAINT dispatch_outbox_event_type_check
CHECK (event_type IN ('ORDER_CREATED', 'ORDER_REDISPATCH'));

ALTER TABLE dispatch_outbox
DROP CONSTRAINT IF EXISTS dispatch_outbox_order_event_uidx;

CREATE UNIQUE INDEX dispatch_outbox_order_created_uidx
ON dispatch_outbox(order_id)
WHERE event_type = 'ORDER_CREATED';

CREATE UNIQUE INDEX dispatch_outbox_redispatch_round_uidx
ON dispatch_outbox(order_id, (payload->>'roundKey'))
WHERE event_type = 'ORDER_REDISPATCH';