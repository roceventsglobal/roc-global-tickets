export async function onRequestGet(context) {
  const { request, env } = context;
  const auth = authorizeAdmin(request, env);
  if (!auth.ok) return json(auth.error, auth.status);

  try {
    const ordersRes = await env.DB.prepare(
      "SELECT * FROM orders ORDER BY id DESC"
    ).all();

    const ticketsRes = await env.DB.prepare(
      "SELECT * FROM tickets ORDER BY id DESC"
    ).all();

    const logsRes = await env.DB.prepare(
      "SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100"
    ).all();

    return json({
      ok: true,
      orders: ordersRes.results || [],
      tickets: ticketsRes.results || [],
      auditLogs: logsRes.results || []
    });
  } catch (err) {
    return json({ error: "Failed to load admin data: " + err.message }, 500);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const auth = authorizeAdmin(request, env);
  if (!auth.ok) return json(auth.error, auth.status);

  try {
    const body = await request.json();
    const action = String(body.action || "").trim();
    const reference = String(body.reference || "").trim().toUpperCase();

    if (action === "ADD_EVENT") {
      const ev = body.event || {};
      const evId = String(ev.id || ("EVT-" + Date.now())).trim();
      const title = String(ev.name || ev.title || "").trim();
      const eventDate = String(ev.date || "").trim();
      const venue = String(ev.location || "").trim();
      const description = String(ev.description || "").trim();
      const imageData = String(ev.image || "").trim();
      const pricesJson = JSON.stringify(ev.prices || {});

      if (!title) return json({ error: "Event title is required." }, 400);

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
        INSERT OR REPLACE INTO events (id, title, event_date, venue, description, image_data, prices_json, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `).bind(evId, title, eventDate, venue, description, imageData, pricesJson).run();

      await writeAuditLog(env, auth.email, "ADD_EVENT", evId, `Added event: ${title}`);
      return json({ ok: true, id: evId });
    }

    if (action === "SAVE_NOTE") {
      const note = String(body.adminNotes || "");
      await env.DB.prepare(
        "UPDATE orders SET admin_notes = ?, updated_at = datetime('now') WHERE order_reference = ?"
      ).bind(note, reference).run();

      await writeAuditLog(env, auth.email, "SAVE_NOTE", reference, note);
      return json({ ok: true, reference });
    }

    if (action === "APPROVE_PAYMENT" || action === "REJECT_PAYMENT") {
      const nextStatus = action === "APPROVE_PAYMENT" ? "APPROVED" : "REJECTED";
      const res = await env.DB.prepare(
        "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE order_reference = ?"
      ).bind(nextStatus, reference).run();

      if (!res.meta || res.meta.changes === 0) {
        return json({ error: "Order not found." }, 404);
      }

      await writeAuditLog(env, auth.email, action, reference, `Status set to ${nextStatus}`);
      return json({ ok: true, reference, status: nextStatus });
    }

    if (action === "ISSUE_TICKETS") {
      const order = await env.DB.prepare(
        "SELECT * FROM orders WHERE order_reference = ?"
      ).bind(reference).first();

      if (!order) return json({ error: "Order not found." }, 404);
      if (order.status !== "APPROVED") {
        return json({ error: "Order payment must be APPROVED before issuing tickets." }, 400);
      }
      if (Number(order.ticket_issued) === 1) {
        return json({ error: "Tickets have already been issued for this order." }, 409);
      }

      const qty = Number(order.quantity || 1);
      const createdTickets = [];

      for (let i = 1; i <= qty; i++) {
        const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
        const code = `RGE-TKT-${reference.replace("RGE-", "")}-${i}-${rand}`;
        const qrPayload = `RGEGLOBAL|${code}|${reference}|${order.customer_email}`;

        await env.DB.prepare(`
          INSERT INTO tickets (
            ticket_code, qr_payload, order_reference, event_title, tier_name, customer_email, used
          ) VALUES (?, ?, ?, ?, ?, ?, 0)
        `).bind(code, qrPayload, reference, order.event_title, order.tier_name, order.customer_email).run();

        createdTickets.push({ code, qrPayload });
      }

      await env.DB.prepare(
        "UPDATE orders SET ticket_issued = 1, updated_at = datetime('now') WHERE order_reference = ?"
      ).bind(reference).run();

      await writeAuditLog(env, auth.email, "ISSUE_TICKETS", reference, `Issued ${qty} ticket(s)`);
      return json({ ok: true, reference, tickets: createdTickets });
    }

    if (action === "GATE_CHECKIN") {
      const ticketCode = String(body.ticketCode || "").trim().toUpperCase();
      if (!ticketCode) return json({ error: "Ticket code is required." }, 400);

      const ticket = await env.DB.prepare(
        "SELECT * FROM tickets WHERE UPPER(ticket_code) = ?"
      ).bind(ticketCode).first();

      if (!ticket) return json({ error: "Ticket not found." }, 404);
      if (Number(ticket.used) === 1) {
        return json({ error: `Ticket already used at ${ticket.used_at || "earlier"}.` }, 409);
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE tickets SET used = 1, used_at = ? WHERE id = ?"
      ).bind(nowIso, ticket.id).run();

      await writeAuditLog(env, auth.email, "GATE_CHECKIN", ticketCode, "Marked ticket USED");
      return json({ ok: true, ticketCode, usedAt: nowIso });
    }

    return json({ error: "Unsupported admin action." }, 400);
  } catch (err) {
    return json({ error: "Admin action failed: " + err.message }, 500);
  }
}

function authorizeAdmin(request, env) {
  const expectedEmail = String(env.ADMIN_EMAIL || "roceventsglobal@gmail.com").trim().toLowerCase();
  const expectedKey = String(env.ADMIN_PASSKEY || "").trim();

  const headerEmail = String(request.headers.get("x-admin-email") || "").trim().toLowerCase();
  const headerKey = String(request.headers.get("x-admin-passkey") || "").trim();

  if (!expectedKey) {
    return { ok: false, status: 503, error: { error: "ADMIN_PASSKEY environment variable is not configured." } };
  }
  if (headerEmail !== expectedEmail || headerKey !== expectedKey) {
    return { ok: false, status: 401, error: { error: "Unauthorized administrator access." } };
  }
  return { ok: true, email: expectedEmail };
}

async function writeAuditLog(env, adminEmail, action, target, details) {
  await env.DB.prepare(
    "INSERT INTO audit_logs (admin_email, action, target, details) VALUES (?, ?, ?, ?)"
  ).bind(adminEmail, action, target, details).run();
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });
}
