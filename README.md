# 🐟 FreshCatch Fish Stall Software & Free WhatsApp Bot

A complete, zero-cost fish stall management & WhatsApp ordering software with **English + Malayalam + Manglish** support.

## Features
1. **Admin Dashboard (`http://localhost:3000`)**
   - Update daily fish rates (`₹/kg`), cleaning fees, stock, and availability (`In Stock` / `Sold Out`).
   - View incoming orders from both the **WhatsApp Bot** and **Customer Web Order Page**.
   - Clickable **📍 Open Google Maps** button on every order that includes a customer's location pin.
   - 1-click order status updates (`Pending` → `Confirmed` → `Cleaning` → `Out for Delivery` → `Delivered`) with automatic WhatsApp notifications.

2. **Free QR-Scan WhatsApp Bot**
   - Connect your WhatsApp number via **Linked Devices → Scan QR Code** (powered by `@whiskeysockets/baileys`, no paid API required).
   - Customers message `menu` / `fish` / `മീൻ` → Bot replies with today's fresh fish & rates.
   - Fish menus use photo **link-preview order cards**. Tap the card or its URL to open that fish directly, choose **Weight / അളവ്** or **Amount / ₹ തുക**, select a cut, then send the order on WhatsApp. Preview rendering depends on the WhatsApp client; the explicit link is always included.
   - **Public Web Order URL** must be the shop's reachable website URL (for example `https://your-shop.example/order`). Both the homepage and `/order` URL work, and fish links preserve the selected language. Attached-photo fallbacks still include the order URL.
   - Customers reply with items & quantity (e.g., `1 1kg, 4 500g` or `Ayila 1.5kg curry cut` or `മത്തി അര കിലോ`).
   - Customers share their **WhatsApp Location 📍** pin → Bot confirms the order and saves the Google Maps link in your dashboard!

3. **Mobile Customer Web Order Link (`http://localhost:3000/order`)**
   - Customers choose fish, weight or a rupee budget, and their preferred cut. They can open a WhatsApp draft for a single fish or their entire basket, without filling in a form or sharing GPS first.
   - Customers must tap **Send** in WhatsApp; the shop confirms availability, final weight, price and delivery in chat. Opening a draft does not create a website order.
   - An optional **Prefer to book here?** form saves a website order with an address or GPS pin and cash-on-delivery or configured UPI payment.
   - Set the shop's real WhatsApp number in **Admin → Settings** before sharing the site. The initial number is a demo value.

4. **Daily Price List & Broadcast Generator**
   - Generates a formatted WhatsApp message in Bilingual (`En + മല`), Malayalam, Manglish, or English.
   - Copy & paste into your WhatsApp Broadcast List / Status (100% ban-safe) or send directly to saved bot customers.

## Quick Start
```bash
npm install
npm start
```
Then open:
- **Admin Dashboard**: `http://localhost:3000`
- **Customer Order Page**: `http://localhost:3000/order`

### Sharing the Web Order Link on the Internet (Free)
To let customers open `/order` from anywhere on their phone (not just your Wi-Fi), run a free tunnel such as Cloudflare Quick Tunnel:
```bash
cloudflared tunnel --url http://localhost:3000
```
Copy the generated `https://....trycloudflare.com` URL and paste `https://....trycloudflare.com/order` into **Settings → Public Web Order URL** in the Admin Dashboard.

## Run Tests
```bash
npm test
```
