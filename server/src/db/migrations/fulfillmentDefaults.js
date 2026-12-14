module.exports = {
  version: '010-fulfillment-defaults',
  sql: `
    ALTER TABLE fulfillments
      ALTER COLUMN carrier SET DEFAULT 'Manual delivery',
      ALTER COLUMN rider_name DROP DEFAULT,
      ALTER COLUMN rider_phone DROP DEFAULT,
      ALTER COLUMN vehicle_reg DROP DEFAULT;
    UPDATE fulfillments
      SET carrier = CASE WHEN carrier = 'Westlands Central Lab Express Dispatch (DEMO)' THEN 'Manual delivery' ELSE carrier END,
          rider_name = NULLIF(rider_name, 'Westlands Central Lab Dispatch'),
          rider_phone = NULLIF(rider_phone, '+254 700 918 274'),
          vehicle_reg = NULLIF(vehicle_reg, 'Electric Moto Transporter #EK-E12')
      WHERE carrier = 'Westlands Central Lab Express Dispatch (DEMO)'
         OR rider_name = 'Westlands Central Lab Dispatch'
         OR rider_phone = '+254 700 918 274'
         OR vehicle_reg = 'Electric Moto Transporter #EK-E12';
  `
};
