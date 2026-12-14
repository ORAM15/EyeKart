module.exports = {
  version: '013-lens-prices-pr119',
  sql: `
    DELETE FROM lens_prices
    WHERE kind = 'type' AND option_key = 'Digital Free-Form Progressive';

    INSERT INTO lens_prices (kind, option_key, price_minor) VALUES
      ('type', 'Single Vision (Distance)', 0),
      ('type', 'Single Vision (Near)', 0),
      ('type', 'Digital Non-Rx Screen', 180000),
      ('type', 'Free-Form Progressive', 850000),
      ('type', 'anti_fatigue', 180000),
      ('index', '1.61', 500000),
      ('coating', 'BlueShield UV420 High-Energy Filter', 0),
      ('coating', 'Crizal-Grade Hydrophobic Anti-Glare', 0),
      ('coating', 'Diamond Hard-Coat Scratch Armour', 0)
    ON CONFLICT (kind, option_key) DO UPDATE SET price_minor = EXCLUDED.price_minor;
  `
};
