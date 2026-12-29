// Pinned and hash-checked: this script runs on the app's origin, with a signed-in user's session.
// To upgrade, take the new version's file and hash it: openssl dgst -sha384 -binary <file> | base64
const script = "https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.89.0/dist/browser/standalone.js";
const integrity = "sha384-xe2T/vWpnA8/GyHv6E94/qAF/Ajwj9UzVI2Q5fRon0voFzu5RRIIc+3+XDsFp5zB";

// Scalar's defaults involve its own services; none is needed to read the document and try requests.
const configuration = JSON.stringify({
  proxyUrl: "", // requests go straight to this server, never through proxy.scalar.com
  telemetry: false,
  agent: { disabled: true },
  mcp: { disabled: true },
  showDeveloperTools: "never", // its share and deploy buttons upload the document
  hideOpenInAiLinks: true,
  hideClientButton: true,
});

const html = `<!doctype html>
<html>
  <head>
    <title>Team Board API</title>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <script id="api-reference" data-url="/api/v1/openapi.json" data-configuration='${configuration}'></script>
    <script src="${script}" integrity="${integrity}" crossorigin="anonymous"></script>
  </body>
</html>`;

export const GET = () => new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
