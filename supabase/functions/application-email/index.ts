const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!resendApiKey) {
      return new Response(JSON.stringify({ error: "RESEND_API_KEY is not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const token = authorization.slice("Bearer ".length);
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: anonKey ?? "" },
    });
    if (!userResponse.ok) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const user = await userResponse.json();

    const body = await request.json();
    const formType = body.form_type === "coordinator" ? "Coordinator" : "Member";
    const answers = body.answers && typeof body.answers === "object" ? body.answers : {};
    const applicantName = answers.full_name || "Applicant";
    const applicantEmail = answers.email || answers.contact_detail || user.email || "";

    const rows = Object.entries(answers)
      .filter(([key]) => key !== "email_updates_opt_in")
      .map(([key, value]) => {
        const displayValue = Array.isArray(value) ? value.join(", ") : String(value ?? "");
        return `<tr><td style="padding:6px;border:1px solid #ddd"><strong>${escapeHtml(key)}</strong></td><td style="padding:6px;border:1px solid #ddd">${escapeHtml(displayValue)}</td></tr>`;
      })
      .join("");

    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "NUØN Science Club <onboarding@resend.dev>",
        to: ["nuon.sclub@gmail.com"],
        reply_to: applicantEmail ? [String(applicantEmail)] : undefined,
        subject: `New ${formType.toLowerCase()} application: ${String(applicantName)}`,
        html: `<h2>New ${formType} application</h2><p><strong>Applicant:</strong> ${escapeHtml(applicantName)}</p><p><strong>Applicant email:</strong> ${escapeHtml(applicantEmail)}</p><table style="border-collapse:collapse">${rows}</table>`,
      }),
    });

    if (!emailResponse.ok) {
      const detail = await emailResponse.text();
      return new Response(JSON.stringify({ error: "Resend delivery failed", detail }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ sent: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
