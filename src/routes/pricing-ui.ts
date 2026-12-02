import { renderPublicContentShell, renderPublicFooter } from './ui/public-content';
import { logoBase64 } from './admin/shared';

const pricingStyles = `
        *, *::before, *::after { margin: 0; padding: 0; box-sizing: border-box; }
        :root {
            --bg: #09090b; --text: #fafafa; --text-secondary: #a1a1aa; --text-muted: #71717a;
            --border: rgba(255,255,255,0.08); --card-bg: rgba(255,255,255,0.03);
            --accent: #10a37f; --accent-hover: #0d8c6d;
            --purple: #7c3aed; --purple-glow: rgba(124,58,237,0.12);
        }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: var(--bg); color: var(--text);
            min-height: 100vh; -webkit-font-smoothing: antialiased;
        }
        a { color: inherit; text-decoration: none; }

        /* Nav */
        .nav {
            display: flex; align-items: center; justify-content: space-between;
            max-width: 1200px; margin: 0 auto; padding: 1.25rem 2rem;
            border-bottom: 1px solid var(--border);
        }
        .nav-brand { display: flex; align-items: center; gap: 0.625rem; font-weight: 600; }
        .nav-brand img { width: 24px; height: 24px; filter: invert(1); }
        .nav-links { display: flex; gap: 1.5rem; align-items: center; }
        .nav-link { font-size: 0.875rem; color: var(--text-muted); transition: color 0.15s; }
        .nav-link:hover { color: var(--text); }
        .nav-cta {
            padding: 0.5rem 1rem; border-radius: 6px; border: 1px solid var(--border);
            color: var(--text-secondary); font-weight: 500; transition: all 0.15s;
        }
        .nav-cta:hover { border-color: rgba(255,255,255,0.2); color: var(--text); }

        /* Header */
        .header {
            text-align: center; padding: 5rem 2rem 1rem;
            max-width: 640px; margin: 0 auto;
        }
        .header-badge {
            display: inline-flex; align-items: center; gap: 0.4rem;
            padding: 0.35rem 0.85rem; border-radius: 20px;
            background: var(--purple-glow); color: var(--purple);
            font-size: 0.78rem; font-weight: 600; margin-bottom: 1.5rem;
        }
        .header h1 {
            font-size: clamp(2rem, 4vw, 3rem); font-weight: 800;
            letter-spacing: -0.03em; line-height: 1.1; margin-bottom: 1rem;
        }
        .header p { font-size: 1.1rem; color: var(--text-muted); line-height: 1.6; }

        /* Grid */
        .grid {
            display: grid; grid-template-columns: repeat(2, 1fr); gap: 1px;
            max-width: 1200px; margin: 3rem auto; padding: 0 2rem;
        }

        /* Card */
        .card {
            background: var(--card-bg); border: 1px solid var(--border);
            border-radius: 16px; padding: 2rem; position: relative;
            display: flex; flex-direction: column; transition: all 0.2s;
        }
        .card:hover { border-color: rgba(255,255,255,0.15); transform: translateY(-2px); }
        .card.featured {
            border-color: var(--accent); background: rgba(16,163,127,0.04);
            box-shadow: 0 0 40px rgba(16,163,127,0.08);
        }
        .card-badge {
            position: absolute; top: -0.6rem; left: 50%; transform: translateX(-50%);
            background: var(--accent); color: #fff; font-size: 0.7rem; font-weight: 700;
            padding: 0.2rem 0.75rem; border-radius: 10px; letter-spacing: 0.05em;
        }
        .card-icon { font-size: 1.75rem; margin-bottom: 1rem; }
        .card-name {
            font-size: 1rem; font-weight: 600; color: var(--text); margin-bottom: 0.25rem;
        }
        .card-desc {
            font-size: 0.82rem; color: var(--text-muted); margin-bottom: 1.5rem; min-height: 2.5rem;
        }
        .price {
            display: flex; align-items: baseline; gap: 0.35rem; margin-bottom: 1.75rem;
        }
        .price-amount { font-size: 2.5rem; font-weight: 800; letter-spacing: -0.03em; }
        .price-period { font-size: 0.85rem; color: var(--text-muted); }
        .price-free { color: var(--accent); }

        /* Features */
        .features { flex: 1; margin-bottom: 1.75rem; }
        .features li {
            list-style: none; display: flex; align-items: center; gap: 0.5rem;
            font-size: 0.85rem; color: var(--text-secondary); padding: 0.4rem 0;
        }
        .features li::before {
            content: '✓'; color: var(--accent); font-weight: 700; font-size: 0.9rem; width: 1.25rem;
        }
        .features li.dimmed { color: var(--text-muted); }
        .features li.dimmed::before { content: '—'; color: var(--text-muted); }

        /* CTA */
        .cta {
            display: block; text-align: center; padding: 0.75rem 1rem; border-radius: 8px;
            font-weight: 600; font-size: 0.9rem; transition: all 0.15s; cursor: pointer; border: none;
        }
        .cta-primary { background: var(--accent); color: #fff; }
        .cta-primary:hover { background: var(--accent-hover); }
        .cta-outline { background: transparent; border: 1px solid var(--border); color: var(--text-secondary); }
        .cta-outline:hover { border-color: var(--accent); color: var(--accent); }
        .cta-disabled {
            background: var(--card-bg); border: 1px solid var(--border);
            color: var(--text-muted); cursor: default; opacity: 0.7;
        }

        /* FAQ */
        .faq {
            max-width: 640px; margin: 4rem auto; padding: 0 2rem 4rem;
        }
        .faq h2 {
            font-size: 1.5rem; font-weight: 700; margin-bottom: 2rem; text-align: center;
        }
        .faq-item { border-bottom: 1px solid var(--border); padding: 1.25rem 0; }
        .faq-q { font-weight: 600; font-size: 0.95rem; color: var(--text); margin-bottom: 0.5rem; }
        .faq-a { font-size: 0.88rem; color: var(--text-muted); line-height: 1.6; }

        /* Footer */
        .footer {
            max-width: 1200px; margin: 0 auto; padding: 1.5rem 2rem;
            border-top: 1px solid var(--border);
            display: flex; justify-content: space-between; font-size: 0.75rem; color: var(--text-muted);
        }

        /* Responsive */
        @media (max-width: 960px) { .grid { grid-template-columns: repeat(2, 1fr); gap: 1rem; } }
        @media (max-width: 560px) {
            .grid { grid-template-columns: 1fr; gap: 1rem; padding: 0 1.25rem; }
            .header { padding: 3rem 1.25rem 1rem; }
            .nav { padding: 1rem 1.25rem; }
            .nav-links { gap: 1rem; }
        }
`;

function renderPricingNav(): string {
    return `
    <nav class="nav">
        <a href="/" class="nav-brand">
            <img src="data:image/png;base64,${logoBase64}" alt="">
            W-ID
        </a>
        <div class="nav-links">
            <a href="/docs" class="nav-link">Docs</a>
            <a href="/pricing" class="nav-link" style="color:var(--text);">Pricing</a>
            <a href="/login" class="nav-cta">Sign In →</a>
        </div>
    </nav>`;
}

function renderContactScript(): string {
    return `
    <script>
    document.getElementById('contact-form').addEventListener('submit', function(e) {
        e.preventDefault();
        var f = this;
        var btn = f.querySelector('button[type=submit]');
        btn.disabled = true;
        btn.textContent = 'Sending...';
        fetch('/api/contact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: f.name.value,
                email: f.email.value,
                message: f.message.value
            })
        }).then(function(r) { return r.json(); }).then(function(data) {
            if (data.success) {
                f.innerHTML = '<div style="text-align:center;padding:2rem 0;"><div style="font-size:2rem;margin-bottom:0.75rem;">✅</div><h3 style="margin-bottom:0.5rem;">Message Sent!</h3><p style="color:var(--text-muted);font-size:0.9rem;">We\\'ll get back to you within 24 hours.</p></div>';
            } else {
                btn.textContent = 'Send Message →';
                btn.disabled = false;
                alert(data.error || 'Failed to send. Please try again.');
            }
        }).catch(function() {
            btn.textContent = 'Send Message →';
            btn.disabled = false;
            alert('Network error. Please try again.');
        });
    });
    </script>`;
}

export function renderPricingPage(): string {
    return renderPublicContentShell({
        title: 'Pricing — W-ID',
        lang: 'en',
        description: 'Simple, transparent pricing for W-ID. Start free, scale when you\'re ready.',
        styles: pricingStyles,
        nav: renderPricingNav(),
        content: `
    <div class="header">
        <div class="header-badge">🎉 Free during Beta</div>
        <h1>Everything you need, for free</h1>
        <p>Ship auth today. Enterprise plans available when you need them.</p>
    </div>

    <div class="grid" style="grid-template-columns: repeat(2, 1fr); max-width:800px;">
        <!-- Free -->
        <div class="card featured">
            <div class="card-badge">START HERE</div>
            <div class="card-icon">🚀</div>
            <div class="card-name">Free</div>
            <div class="card-desc">Everything you need to ship auth today</div>
            <div class="price">
                <span class="price-amount price-free">$0</span>
                <span class="price-period">forever</span>
            </div>
            <ul class="features">
                <li>All auth methods (OAuth, Passkey, Magic Link, MFA)</li>
                <li>10,000 events / month</li>
                <li>1,000 API calls / month</li>
                <li>ORCID integration</li>
                <li>JavaScript SDK</li>
                <li>Webhook integrations</li>
                <li>Audit logs</li>
                <li>Community support</li>
            </ul>
            <a href="/register" class="cta cta-primary">Get Started Free →</a>
        </div>

        <!-- Enterprise -->
        <div class="card">
            <div class="card-icon">🏢</div>
            <div class="card-name">Enterprise</div>
            <div class="card-desc">For teams that need more scale or custom terms</div>
            <div class="price">
                <span class="price-amount">Custom</span>
            </div>
            <ul class="features">
                <li>Unlimited events & API calls</li>
                <li>Unlimited OAuth clients</li>
                <li>Custom domain (CNAME)</li>
                <li>Custom branding</li>
                <li>SLA guarantee</li>
                <li>Priority support</li>
                <li>SSO for your team</li>
                <li>Dedicated onboarding</li>
            </ul>
            <a href="#contact" class="cta cta-outline">Contact Us →</a>
        </div>
    </div>

    <div class="faq">
        <h2>Frequently Asked Questions</h2>

        <div class="faq-item">
            <div class="faq-q">Is there really a free tier?</div>
            <div class="faq-a">Yes! During our beta, all features are available for free. When paid plans launch, your free tier remains — no bait and switch.</div>
        </div>
        <div class="faq-item">
            <div class="faq-q">What counts as an "event"?</div>
            <div class="faq-a">Events include logins, token exchanges, password resets, and other authentication actions. Page views and static asset loads don't count.</div>
        </div>
        <div class="faq-item">
            <div class="faq-q">Can I upgrade later?</div>
            <div class="faq-a">Yes. If you outgrow the Free tier, contact us for an Enterprise plan. Your data and configurations carry over seamlessly.</div>
        </div>
        <div class="faq-item">
            <div class="faq-q">Do you support ORCID for academic use?</div>
            <div class="faq-a">Yes! W-ID has native ORCID integration, including publication listing. This is included in all plans — even Free.</div>
        </div>
    </div>

    <!-- Contact -->
    <div id="contact" style="max-width:520px; margin:0 auto 4rem; padding:0 2rem;">
        <h2 style="font-size:1.5rem; font-weight:700; margin-bottom:0.5rem; text-align:center;">Get in Touch</h2>
        <p style="text-align:center; color:var(--text-muted); font-size:0.9rem; margin-bottom:2rem;">Need a custom plan or have questions? We'd love to hear from you.</p>
        <form id="contact-form" style="display:grid; gap:1rem;">
            <input type="text" name="name" placeholder="Your Name" required style="padding:0.75rem 1rem; background:var(--card-bg); border:1px solid var(--border); border-radius:8px; color:var(--text); font-size:0.9rem;">
            <input type="email" name="email" placeholder="you@company.com" required style="padding:0.75rem 1rem; background:var(--card-bg); border:1px solid var(--border); border-radius:8px; color:var(--text); font-size:0.9rem;">
            <textarea name="message" placeholder="Tell us about your project..." rows="4" style="padding:0.75rem 1rem; background:var(--card-bg); border:1px solid var(--border); border-radius:8px; color:var(--text); font-size:0.9rem; resize:vertical;"></textarea>
            <button type="submit" class="cta cta-primary" style="border:none; cursor:pointer;">Send Message →</button>
        </form>
    </div>`,
        footer: renderPublicFooter({ className: 'footer' }),
        scripts: renderContactScript(),
    });
}
