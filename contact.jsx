/* ─── IL MANO Client Services ─── */

const CONTACT_DIRECTORY = [
  {
    title: "General inquiries",
    email: "info@ilmanogallery.com"
  },
  {
    title: "Orders, shipping & returns",
    email: "support@ilmanogallery.com"
  },
  {
    title: "Product information & authentication",
    email: "support@ilmanogallery.com"
  },
  {
    title: "Collaborations & partnerships",
    email: "partnerships@ilmanogallery.com"
  },
  {
    title: "Press & media",
    email: "press@ilmanogallery.com"
  },
  {
    title: "Privacy inquiries",
    email: "privacy@ilmanogallery.com"
  }
];

const ContactPage = () => {
  const [status, setStatus] = React.useState("idle");
  const [feedback, setFeedback] = React.useState("");
  const submitting = React.useRef(false);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (submitting.current) return;

    const form = e.currentTarget;
    const fields = Object.fromEntries(
      new FormData(form).entries()
    );

    submitting.current = true;
    setStatus("sending");
    setFeedback("");

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(fields)
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || result.ok !== true) {
        throw new Error(
          result.error ||
          "We could not confirm your submission. Please contact us by email."
        );
      }

      form.reset();

      setStatus("success");
      setFeedback(
        "Thank you for contacting IL MANO. Your inquiry has been received. Our Client Services team will be in touch shortly."
      );

    } catch (error) {
      setStatus("error");
      setFeedback(
        error.message ||
        "Unable to submit your inquiry. Please try again."
      );

    } finally {
      submitting.current = false;
    }
  };

  return (
    <>
      <Nav
        cartCount={0}
        onOpenCart={() => {
          window.location.href = "/#collection";
        }}
        transparent={false}
      />

      <main className="info-page contact-page">

        <header className="info-page__head">

          <div className="section__index">
             Contact Us
          </div>

          <h1 className="section__title">
            Client <em>Services.</em>
          </h1>

          <p className="info-page__intro">
            For assistance with your order, our collections
            or other inquiries, please contact us below.
          </p>
<a
            className="contact-page__jump"
            href="#contact-inquiry"
          >
            <span>Send an inquiry</span>
            <span aria-hidden="true">↓</span>
          </a>
        </header>

        <div className="contact-page__grid">

          {/* Contact directory */}

          <section className="contact-directory">

            <h2>Contact directory</h2>

            <dl>
              {CONTACT_DIRECTORY.map((item) => (
                <div
                  className="contact-directory__row"
                  key={item.title}
                >
                  <dt>{item.title}</dt>

                  <dd>
                    <a href={`mailto:${item.email}`}>
                      {item.email}
                    </a>
                  </dd>
                </div>
              ))}
            </dl>
<div className="contact-page__help">
  <p>Need a quick answer?</p>

  <a href="/faq">
    View our frequently asked questions.
  </a>
</div>
          </section>

          {/* Contact form */}

<section
  className="contact-inquiry"
  id="contact-inquiry"
  tabIndex={-1}
>
            <h2>Send an inquiry</h2>

<form
  className="contact-form"
  onSubmit={handleSubmit}
>
  <div hidden style={{ display: "none" }}>
  <label htmlFor="contact-website">
    Leave this field empty
  </label>

  <input
    id="contact-website"
    name="website"
    type="text"
    tabIndex={-1}
    autoComplete="off"
  />
</div>
              <div className="contact-form__field">
                <label htmlFor="contact-name">
                  Full name
                </label>

                <input
                  id="contact-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  maxLength={100}
                  required
                />
              </div>

              <div className="contact-form__field">
                <label htmlFor="contact-email">
                  Email address
                </label>

                <input
                  id="contact-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  required
                />
              </div>

              <div className="contact-form__field">
                <label htmlFor="contact-category">
                  Nature of inquiry
                </label>

                <select
                  id="contact-category"
                  name="category"
                  defaultValue=""
                  required
                >
                  <option value="" disabled>
                    Select an inquiry type
                  </option>

                  <option value="general">
                    General inquiries
                  </option>

                  <option value="orders">
                    Orders and order modifications
                  </option>

                  <option value="shipping">
                    Shipping and delivery
                  </option>

                  <option value="returns">
                    Returns and exchanges
                  </option>

                  <option value="products">
                    Product information and sizing
                  </option>

                  <option value="authentication">
                    Authenticity and NFC verification
                  </option>

                  <option value="partnerships">
                    Collaborations and partnerships
                  </option>

                  <option value="press">
                    Press and media
                  </option>

                  <option value="privacy">
                    Privacy inquiries
                  </option>
                </select>
              </div>

              <div className="contact-form__field">
                <label htmlFor="contact-order">
                  Order number (optional)
                </label>

                <input
                  id="contact-order"
                  name="orderNumber"
                  type="text"
                  maxLength={100}
                />
              </div>

              <div className="contact-form__field">
                <label htmlFor="contact-message">
                  Message
                </label>

                <textarea
                  id="contact-message"
                  name="message"
                  rows={6}
                  maxLength={5000}
                  required
                />
              </div>

<div className="contact-form__disclosures">
  <p className="contact-form__notice">
    Please do not include sensitive personal or financial
    information in your inquiry.
  </p>

  <p className="contact-form__privacy">
    Your information will be handled in
    accordance with our{" "}
    <a href="/privacy">Privacy Policy</a>.
  </p>
</div>

              <button
  className="contact-form__submit"
  type="submit"
  disabled={status === "sending"}
>
  {status === "sending"
    ? "Sending..."
    : "Send inquiry →"}
</button>

<p
  className={`contact-form__status contact-form__status--${status}`}
  role="status"
  aria-live="polite"
>
  {feedback}
</p>

            </form>

          </section>

        </div>


      </main>

      <Footer />
    </>
  );
};

const mountContactPage = () => {
  const root = ReactDOM.createRoot(
    document.getElementById("root")
  );

  root.render(<ContactPage />);
};

Object.assign(window, { mountContactPage });
