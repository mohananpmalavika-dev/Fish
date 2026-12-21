const sharp = require('sharp');
const { prepareWAMessageMedia } = require('@whiskeysockets/baileys');
const { buildFishOrderUrl, getFishDisplayName, formatSingleFishCardCaption } = require('./formatter');

// A URL preview is a navigable fish card. An attached photo opens the media viewer.
// Uses Baileys' supported WAUrlInfo fields, including its uploaded preview thumbnail.
async function createFishOrderMessage({ fish, settings, lang = 'bilingual', imageBuffer = null, upload = null }) {
  const text = formatSingleFishCardCaption(fish, settings, lang);
  const url = buildFishOrderUrl(fish, settings, lang);
  const fallback = imageBuffer ? { image: imageBuffer, caption: text } : { text, linkPreview: null };
  if (!url) return fallback;

  const linkPreview = {
    'canonical-url': url,
    'matched-text': url,
    title: `${getFishDisplayName(fish, lang)} · ₹${fish.price_per_kg}/kg`,
    description: lang === 'ml'
      ? '₹ തുകയോ അളവോ നൽകാം · കട്ട് തിരഞ്ഞെടുത്ത് WhatsApp വഴി ഓർഡർ ചെയ്യാം'
      : 'Choose ₹ amount or weight · Pick your cut · Order on WhatsApp'
  };
  if (imageBuffer) {
    try {
      const preview = await sharp(imageBuffer).rotate()
        .resize({ width: 800, height: 600, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
      linkPreview.jpegThumbnail = await sharp(preview.data).resize({ width: 240 }).jpeg({ quality: 65 }).toBuffer();
      if (upload) {
        try {
          const media = await prepareWAMessageMedia({
            image: preview.data, jpegThumbnail: linkPreview.jpegThumbnail,
            mimetype: 'image/jpeg', width: preview.info.width, height: preview.info.height
          }, { upload, mediaTypeOverride: 'thumbnail-link' });
          linkPreview.highQualityThumbnail = media.imageMessage;
        } catch {
          // The embedded thumbnail and explicit order URL still work without a large preview.
        }
      }
    } catch {
      // Preserve the existing photo + caption link for unsupported image formats.
      return fallback;
    }
  }
  return { text, linkPreview };
}

module.exports = { createFishOrderMessage };
