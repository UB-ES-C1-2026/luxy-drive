-- Migration: experience_image_url
-- Nunca edites una migración ya mergeada: crea una nueva.

-- Fotografía propia de un anuncio (US-015.b). NULL = sin foto propia: el front muestra
-- la imagen por defecto de su categoría. La API solo guarda direcciones seguras
-- (https:// o /images/...); el CHECK solo limita la longitud.
ALTER TABLE experiences ADD COLUMN image_url TEXT
  CHECK (image_url IS NULL OR length(image_url) <= 2048);
