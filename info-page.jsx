/* ─── Generic info/legal/FAQ page shell ─── */

const InfoPage = ({ slug }) => {
  const page = window.IL_MANO_PAGES[slug];
  if (!page) return <NotFoundBody />;

  const isShippingPage = slug === "shipping-returns";
const isCommitmentsPage = slug === "code-of-conduct";
  const renderItem = (it, j) => (
    <div className="info-page__qa" key={j}>
      <h3>{it.q}</h3>
      <p>{it.a}</p>
    </div>
  );

  return (
    <>
      <Nav
        cartCount={0}
        onOpenCart={() => {
          window.location.href = "/#collection";
        }}
        transparent={false}
      />

<main
  className={
    "info-page" +
    (isShippingPage ? " info-page--shipping" : "") +
    (isCommitmentsPage ? " info-page--commitments" : "")
  }
>
        <header className="info-page__head">
<div className="section__index">{page.eyebrow}</div>
          <h1
            className="section__title"
            dangerouslySetInnerHTML={{ __html: page.title }}
          />

          {page.intro && (
            <p
              className="info-page__intro"
              dangerouslySetInnerHTML={{ __html: page.intro }}
            />
          )}
        </header>

        <div className="info-page__body">
          {page.sections.map((s, i) => {

            const items = s.items || [];

            const isShippingSection =
              isShippingPage && s.id === "shipping";

            const shippingRows = items.filter(
              it => typeof it.a === "string" &&
              it.a.includes(" | ")
            );

            const processingItems = items.filter(
              it => it.q === "Order processing"
            );

            const shippingDetails = items.filter(
              it => it.q !== "Order processing" &&
              !(typeof it.a === "string" &&
              it.a.includes(" | "))
            );

            return (
              <section
                key={i}
                className="info-page__section"
                id={s.id}
              >
                <h2>{s.heading}</h2>

                {isShippingSection ? (
                  <>
                    {processingItems.map(renderItem)}

                    {shippingRows.length > 0 && (
                      <table
                        className="shipping-table"
                        aria-label="Shipping options"
                      >
                        <thead>
                          <tr>
                            <th scope="col">Service</th>
                            <th scope="col">Delivery</th>
                            <th scope="col">Cost</th>
                          </tr>
                        </thead>

                        <tbody>
                          {shippingRows.map((it, j) => {

                            const [delivery, cost] =
                              it.a.split(" | ");

                            return (
                              <tr key={j}>
                                <td>{it.q}</td>
                                <td>{delivery}</td>
                                <td>{cost}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}

                    {s.body && (
                      <p className="shipping-note">
                        {s.body}
                      </p>
                    )}

                    {shippingDetails.map(renderItem)}
                  </>
                ) : (
                  <>
{s.body && (
  <p>
    {isCommitmentsPage && s.id === "reporting-a-concern"
      ? s.body.split(/(Client Services)/).map((part, index) =>
          part === "Client Services"
            ? <a key={index} href="/contact">{part}</a>
            : part
        )
      : s.body}
  </p>
)}
                    {items.map(renderItem)}
                  </>
                )}

              </section>
            );
          })}
        </div>
      </main>

      <Footer />
    </>
  );
};

const NotFoundBody = () => (
  <main className="info-page info-page--404">
    <div className="section__index">— 404</div>

    <h1 className="section__title">
      Page not <em>found.</em>
    </h1>

    <p className="info-page__intro">
      The page you're looking for doesn't exist
      or has moved.
    </p>

    <a
      href="/"
      className="cta"
      style={{ maxWidth: 220, marginTop: 24 }}
    >
      Back home
    </a>
  </main>
);

const mountInfoPage = (slug) => {
  const root = ReactDOM.createRoot(
    document.getElementById("root")
  );

  if (slug === "404") {
    root.render(
      <>
        <Nav
          cartCount={0}
          onOpenCart={() => {
            window.location.href = "/#collection";
          }}
          transparent={false}
        />

        <NotFoundBody />
        <Footer />
      </>
    );
  } else {
    root.render(<InfoPage slug={slug} />);
  }
};

Object.assign(window, { mountInfoPage });
