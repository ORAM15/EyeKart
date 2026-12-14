module.exports = {
  version: '011-lens-prices',
  sql: `
    CREATE TABLE lens_prices (
      kind text NOT NULL CHECK (kind IN ('type', 'index', 'coating')),
      option_key text NOT NULL,
      price_minor integer NOT NULL CHECK (price_minor >= 0),
      PRIMARY KEY (kind, option_key)
    );
    INSERT INTO lens_prices (kind, option_key, price_minor) VALUES
      ('type', 'Single Vision', 0),
      ('type', 'Digital Single Vision', 0),
      ('type', 'Blue Defense Plano', 180000),
      ('type', 'Office Near-Variable', 650000),
      ('type', 'Digital Free-Form Progressive', 1250000),
      ('index', '1.50', 0),
      ('index', '1.56', 240000),
      ('index', '1.60', 480000),
      ('index', '1.67', 820000),
      ('index', '1.74', 1450000),
      ('coating', 'Anti-Glare AR', 150000),
      ('coating', 'BlueShield 420nm', 180000),
      ('coating', 'BlueShield UV420 High-Energy Filter', 180000),
      ('coating', 'Crizal-Grade Hydrophobic Anti-Glare', 150000),
      ('coating', 'Diamond Hard-Coat Scratch Armour', 140000);
  `
};
