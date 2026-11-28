export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const body = await request.json();
    const orderRef = String(body.order_id || body.order_reference || "").trim().toUpperCase();
    const txHash = String(body.tx_hash || body.txid || "").trim();

    if (!orderRef || !txHash) {
      return json({ ok: false, error: "Order reference and transaction ID are required." }, 400);
    }

    await env.DB.prepare(
      "UPDATE orders SET tx_hash = ?, updated_at = datetime('now') WHERE order_reference = ?"
    ).bind(txHash, orderRef).run();

    return json({ ok: true, order_reference: orderRef, tx_hash: txHash });
  } catch (err) {
    return json({ ok: false, error: "Failed to save transaction ID: " + err.message }, 500);
  }
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });
}
