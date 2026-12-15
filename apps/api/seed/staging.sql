-- Datos de demo de staging (TR-005). Mismas experiencias ficticias que seed/dev.sql, pero
-- todas son del proveedor de demo proveedor.demo@luxydrive.test, que el workflow "Seed staging"
-- registra por la API antes de cargar este archivo.
-- Solo toca lo que es del proveedor de demo: borra y vuelve a crear sus anuncios (y, por el
-- ON DELETE CASCADE, las reservas hechas sobre ellos) y actualiza su perfil. Los anuncios,
-- borradores y reservas de cualquier otra cuenta de staging no se tocan. Se puede repetir.

DELETE FROM experiences
WHERE provider_id = (
  SELECT id FROM users WHERE email = 'proveedor.demo@luxydrive.test' AND role = 'provider'
);

-- Por categoría: 3 disponibles, 1 con la oferta caducada y 1 con el servicio ya pasado.
-- La última columna es original_price_cents (precio antes del descuento de la oferta).
INSERT INTO experiences
  (provider_id, title, description, category, vehicle, location, service_at, capacity,
   price_cents, published, offer_active, offer_expires_at, offer_type, original_price_cents)
SELECT users.id, demo.*
FROM users
CROSS JOIN (
  VALUES
    -- Jets
    ('Vuelo privado a Palma',
     'Vuelo directo de ida en jet ligero, con salida desde terminal privada.',
     'jet', 'Jet ligero de 6 plazas', 'Madrid → Palma',
     unixepoch('now', '+3 days'), 6, 1250000, 1, 1, unixepoch('now', '+2 days'), 'standard', NULL),
    ('Empty leg Barcelona – Niza',
     'Tramo de reposicionamiento con descuento. Horario cerrado por el operador.',
     'jet', 'Jet medio de 8 plazas', 'Barcelona → Niza',
     unixepoch('now', '+5 days'), 8, 690000, 1, 1, unixepoch('now', '+4 days'), 'empty_leg', 980000),
    ('Escapada a Ibiza de última hora',
     'Plazas libres en un vuelo de fin de semana. Precio por el avión completo.',
     'jet', 'Turbohélice de 7 plazas', 'Valencia → Ibiza',
     unixepoch('now', '+2 days'), 7, 480000, 1, 1, unixepoch('now', '+1 day'), 'last_minute', 690000),
    ('Empty leg Sevilla – Lisboa',
     'Oferta de reposicionamiento que ya ha caducado.',
     'jet', 'Jet ligero de 6 plazas', 'Sevilla → Lisboa',
     unixepoch('now', '+6 days'), 6, 520000, 1, 1, unixepoch('now', '-1 day'), 'empty_leg', 760000),
    ('Vuelo a Menorca',
     'Vuelo que ya se ha realizado.',
     'jet', 'Jet medio de 8 plazas', 'Bilbao → Menorca',
     unixepoch('now', '-3 days'), 8, 1100000, 1, 1, unixepoch('now', '-4 days'), 'standard', NULL),

    -- Yates
    ('Día de navegación por la costa de Ibiza',
     'Salida de 8 horas con patrón y tripulación, con parada para baño en calas.',
     'yacht', 'Yate a motor de 24 m', 'Ibiza',
     unixepoch('now', '+4 days'), 10, 650000, 1, 1, unixepoch('now', '+3 days'), 'standard', NULL),
    ('Puesta de sol en la bahía de Palma',
     'Travesía de tarde de 3 horas con aperitivo a bordo.',
     'yacht', 'Velero de 18 m', 'Palma',
     unixepoch('now', '+1 day'), 8, 180000, 1, 1, unixepoch('now', '+12 hours'), 'last_minute', 250000),
    ('Fin de semana por la Costa Brava',
     'Dos días de navegación con noche fondeados y tripulación incluida.',
     'yacht', 'Catamarán de 15 m', 'Roses → Cadaqués',
     unixepoch('now', '+9 days'), 6, 940000, 1, 1, unixepoch('now', '+7 days'), 'standard', NULL),
    ('Travesía a Formentera',
     'Oferta de travesía que ya ha caducado.',
     'yacht', 'Yate a motor de 20 m', 'Ibiza → Formentera',
     unixepoch('now', '+5 days'), 9, 420000, 1, 1, unixepoch('now', '-2 days'), 'last_minute', 560000),
    ('Ruta por Cabo de Gata',
     'Salida que ya se ha realizado.',
     'yacht', 'Velero de 14 m', 'Almería',
     unixepoch('now', '-2 days'), 6, 230000, 1, 1, unixepoch('now', '-3 days'), 'standard', NULL),

    -- Autocaravanas
    ('Ruta por los Picos de Europa',
     'Autocaravana equipada durante 5 días, con kilometraje ilimitado.',
     'camper', 'Autocaravana integral de 4 plazas', 'Oviedo',
     unixepoch('now', '+6 days'), 4, 210000, 1, 1, unixepoch('now', '+5 days'), 'standard', NULL),
    ('Costa da Morte en camper',
     'Furgoneta camper para una semana, recogida y entrega en Santiago.',
     'camper', 'Furgoneta camper de 2 plazas', 'Santiago de Compostela',
     unixepoch('now', '+3 days'), 2, 145000, 1, 1, unixepoch('now', '+2 days'), 'last_minute', 195000),
    ('Pirineo aragonés en familia',
     'Autocaravana perfilada de 6 plazas para 4 días por valles y pueblos de montaña.',
     'camper', 'Autocaravana perfilada de 6 plazas', 'Huesca',
     unixepoch('now', '+10 days'), 6, 180000, 1, 1, unixepoch('now', '+8 days'), 'standard', NULL),
    ('Ruta por la Alpujarra',
     'Oferta de alquiler que ya ha caducado.',
     'camper', 'Furgoneta camper de 4 plazas', 'Granada',
     unixepoch('now', '+4 days'), 4, 120000, 1, 1, unixepoch('now', '-1 day'), 'standard', NULL),
    ('Vuelta por la Costa Vasca',
     'Alquiler que ya se ha realizado.',
     'camper', 'Autocaravana integral de 4 plazas', 'San Sebastián',
     unixepoch('now', '-5 days'), 4, 160000, 1, 1, unixepoch('now', '-6 days'), 'standard', NULL)
) AS demo
WHERE users.email = 'proveedor.demo@luxydrive.test' AND users.role = 'provider';

INSERT INTO provider_profiles (user_id, trade_name, description, phone)
SELECT id, 'Luxy Demo Charters',
       'Proveedor ficticio para las demos: jets, yates y autocaravanas.',
       '+34 600 000 000'
FROM users
WHERE email = 'proveedor.demo@luxydrive.test' AND role = 'provider'
ON CONFLICT (user_id) DO UPDATE SET
  trade_name = excluded.trade_name,
  description = excluded.description,
  phone = excluded.phone;

-- Administrador de demo (US-025): el workflow registra la cuenta por la API como cliente
-- y aquí se le da el rol de admin. Si la cuenta no existe, no cambia nada.
UPDATE users SET is_admin = 1 WHERE email = 'admin.demo@luxydrive.test';
