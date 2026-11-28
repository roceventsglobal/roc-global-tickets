export async function onRequestGet(context) {
  const { env } = context;

  try {
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        event_date TEXT,
        venue TEXT,
        description TEXT,
        image_data TEXT,
        prices_json TEXT,
        is_active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now'))
      )
    `).run();

    const res = await env.DB.prepare(`
      SELECT id, title, event_date, venue, description, image_data, prices_json, is_active, created_at
      FROM events
      WHERE COALESCE(is_active, 1) = 1
      ORDER BY created_at DESC
    `).all();

    const events = (res.results || []).map((row) => {
      let prices = {};
      if (row.prices_json) {
        try {
          prices = JSON.parse(row.prices_json);
        } catch {
          prices = {};
        }
      }
      return {
        id: row.id,
        title: row.title,
        name: row.title,
        event_date: row.event_date || "",
        date: row.event_date || "",
        venue: row.venue || "",
        location: row.venue || "",
        description: row.description || "",
        image: row.image_data || "",
        prices_json: row.prices_json || "{}",
        prices
      };
    });

    return json({ ok: true, events });
  } catch (err) {
    return json({ ok: false, error: "Failed to load events: " + err.message }, 500);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const body = await request.json();
    const buyerName = String(body.buyer_name || "").trim();
    const buyerEmail = String(body.buyer_email || "").trim();
    const buyerPhone = String(body.buyer_phone || "").trim();
    const buyerCountry = String(body.buyer_country || "").trim();
    const eventId = String(body.event_id || "").trim();
    const tierKey = String(body.category_id || "").trim().toLowerCase();
    const quantity = Math.max(1, Math.min(20, Number(body.quantity || 1)));
    const currency = String(body.currency || "TRX").trim().toUpperCase();

    if (!buyerEmail || !eventId || !tierKey) {
      return json({ ok: false, error: "Missing required order fields." }, 400);
    }

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        event_date TEXT,
        venue TEXT,
        description TEXT,
        image_data TEXT,
        prices_json TEXT,
        is_active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now'))
      )
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_reference TEXT UNIQUE,
        customer_email TEXT,
        buyer_name TEXT,
        buyer_email TEXT,
        buyer_phone TEXT,
        buyer_country TEXT,
        event_id TEXT,
        event_title TEXT,
        tier_name TEXT,
        quantity INTEGER DEFAULT 1,
        total_usd REAL DEFAULT 0,
        currency TEXT,
        tx_hash TEXT,
        admin_notes TEXT,
        status TEXT DEFAULT 'PENDING_VERIFICATION',
        ticket_issued INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )
    `).run();

    const ev = await env.DB.prepare(
      "SELECT * FROM events WHERE id = ?"
    ).bind(eventId).first();

    let eventTitle = eventId;
    let unitPrice = 0;

    if (ev) {
      eventTitle = ev.title || eventId;
      let prices = {};
      if (ev.prices_json) {
        try {
          prices = JSON.parse(ev.prices_json);
        } catch {
          prices = {};
        }
      }
      const matchedKey = Object.keys(prices).find((k) => k.toLowerCase() === tierKey);
      if (matchedKey !== undefined) {
        unitPrice = Number(prices[matchedKey] || 0);
      }
    }

    const totalUsd = unitPrice * quantity;
    const orderRef = "RGE-" + Date.now().toString().slice(-8) + "-" + Math.random().toString(36).substring(2, 5).toUpperCase();

    await env.DB.prepare(`
      INSERT INTO orders (
        order_reference, customer_email, buyer_name, buyer_email, buyer_phone, buyer_country,
        event_id, event_title, tier_name, quantity, total_usd, currency, status, ticket_issued
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_VERIFICATION', 0)
    `).bind(
      orderRef,
      buyerEmail,
      buyerName,
      buyerEmail,
      buyerPhone,
      buyerCountry,
      eventId,
      eventTitle,
      tierKey.toUpperCase(),
      quantity,
      totalUsd,
      currency
    ).run();

    return json({
      ok: true,
      order: {
        id: orderRef,
        order_reference: orderRef,
        event_title: eventTitle,
        quantity,
        total_usd: totalUsd,
        currency,
        status: "PENDING_VERIFICATION"
      }
    });
  } catch (err) {
    return json({ ok: false, error: "Failed to create order: " + err.message }, 500);
  }
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });
}
