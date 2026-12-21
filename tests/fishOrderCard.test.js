const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { generateWAMessageContent, proto } = require('@whiskeysockets/baileys');
const { buildFishOrderUrl, formatSingleFishCardCaption } = require('../src/formatter');
const { createFishOrderMessage } = require('../src/fishOrderCard');

module.exports = async function testFishOrderCards(fish) {
  const settings = { public_order_url:'https://fish.example/order?ref=whatsapp#menu' };
  const url = new URL(buildFishOrderUrl(fish, settings, 'ml'));
  assert.equal(url.pathname, '/order');
  assert.equal(url.searchParams.get('ref'), 'whatsapp');
  assert.equal(url.searchParams.get('fish'), String(fish.code));
  assert.equal(url.searchParams.get('lang'), 'ml');
  assert.equal(url.hash, '');
  for (const invalid of ['', 'not-a-url', 'javascript:alert(1)', 'ftp://fish.example', 'https://user:password@fish.example']) {
    assert.equal(buildFishOrderUrl(fish, {public_order_url:invalid}), '');
  }
  assert.equal(new URL(buildFishOrderUrl({code:'a&b/1'},settings)).searchParams.get('fish'),'a&b/1');
  for (const lang of ['bilingual','en','ml','manglish']) {
    const caption = formatSingleFishCardCaption(fish,settings,lang);
    assert(caption.includes(buildFishOrderUrl(fish,settings,lang)));
    assert(caption.includes('₹200'));
    assert(caption.includes('500g'));
  }
  const imageBuffer = fs.readFileSync(path.join(__dirname,'../public/images/fish/mathi.jpg'));
  let uploads = 0;
  const content = await createFishOrderMessage({fish,settings,lang:'ml',imageBuffer,upload:async (_file,options) => {
    uploads++;
    assert.equal(options.mediaType,'image');
    // Local serialization test; nothing is sent to WhatsApp.
    return {mediaUrl:'https://media.example/fish-thumbnail.enc',directPath:'/test-fish-thumbnail'};
  }});
  assert.equal(uploads,1);
  assert.equal(content.image,undefined);
  assert(content.text.includes(url.href));
  assert(content.linkPreview.title.includes(fish.name_ml));
  assert(content.linkPreview.jpegThumbnail.length < 64000);
  assert.equal(content.linkPreview.jpegThumbnail[0],0xff);
  assert.equal(content.linkPreview.jpegThumbnail[1],0xd8);
  assert.equal(content.linkPreview.highQualityThumbnail.directPath,'/test-fish-thumbnail');
  const serialized = await generateWAMessageContent(content,{});
  const decoded = proto.Message.decode(proto.Message.encode(serialized).finish());
  assert.equal(decoded.extendedTextMessage.matchedText,url.href);
  assert.equal(decoded.extendedTextMessage.thumbnailDirectPath,'/test-fish-thumbnail');
  assert.equal(decoded.imageMessage,null);
  const smallCard = await createFishOrderMessage({fish,settings,imageBuffer,upload:async()=>{throw new Error('Upload unavailable');}});
  assert(smallCard.linkPreview.jpegThumbnail.length > 0);
  assert.equal(smallCard.linkPreview.highQualityThumbnail,undefined);
  const noImageCard = await createFishOrderMessage({fish,settings});
  assert.equal(noImageCard.linkPreview['matched-text'],buildFishOrderUrl(fish,settings));
  const noUrlCard = await createFishOrderMessage({fish,settings:{},imageBuffer});
  assert.equal(noUrlCard.image,imageBuffer);
  assert.equal(noUrlCard.linkPreview,undefined);
  assert(noUrlCard.caption.includes('500g'));
  const invalidImage = Buffer.from('invalid image');
  const imageFallback = await createFishOrderMessage({fish,settings,imageBuffer:invalidImage});
  assert.equal(imageFallback.image,invalidImage);
  assert(imageFallback.caption.includes(buildFishOrderUrl(fish,settings)));
};
