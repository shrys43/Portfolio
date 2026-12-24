# Portfolio

## Contact form backend

The contact form API is in `backend/` and uses the Resend API without additional
runtime dependencies. It sends messages to `shraysh870@gmail.com`; visitors'
addresses are set as `reply_to`.

Run locally with Node.js 20 or newer:

```sh
cd backend
cp .env.example .env
# Set RESEND_API_KEY, CONTACT_FROM_EMAIL, and ALLOWED_ORIGINS in .env.
set -a && . ./.env && set +a
npm start
```

In Resend, create an API key and verify the domain used by `CONTACT_FROM_EMAIL`.
Keep the API key only in environment variables; never commit it. For deployment,
run `npm start` from the `backend/` directory and configure `PORT`,
`RESEND_API_KEY`, `CONTACT_FROM_EMAIL`, `CONTACT_TO_EMAIL`, and
`ALLOWED_ORIGINS` as service environment variables. Set `ALLOWED_ORIGINS` to
the exact origin(s) hosting the portfolio, comma-separated.

After deploying the backend, replace `YOUR-BACKEND-URL` in `index.html` with
the deployed service URL. Run backend tests with `npm test` from `backend/`.