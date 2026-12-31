import fs from "node:fs";
import path from "node:path";

const root = path.resolve("examples/real-world");

function write(rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function collection(dir, name, baseUrl) {
  write(`${dir}/x360.collection.yaml`, `kind: collection\nname: ${name}\nversion: 1\nbaseUrl: ${baseUrl}\n`);
  write(`${dir}/environments/public.yaml`, `kind: environment\nname: public\nvariables:\n  baseUrl: ${baseUrl}\n`);
}

function request(dir, file, name, seq, method, url, extra = "") {
  write(
    `${dir}/${file}`,
    `kind: request\nname: ${name}\nseq: ${seq}\nrequest:\n  method: ${method}\n  url: ${url}\n${extra}tests:\n  - name: status is success\n    expression: res.status >= 200 && res.status < 400\n`,
  );
}

collection("jsonplaceholder", "JSONPlaceholder CRUD", "https://jsonplaceholder.typicode.com");
request("jsonplaceholder", "01-list.x360.yaml", "List posts", 1, "GET", "/posts?_limit=3");
request("jsonplaceholder", "02-get.x360.yaml", "Get post", 2, "GET", "/posts/1");
write("jsonplaceholder/03-create.x360.yaml", `kind: request
name: Create post
seq: 3
request:
  method: POST
  url: /posts
  body:
    type: json
    json: |
      {"title":"rover","body":"explore","userId":1}
tests:
  - name: created
    expression: res.status === 201
`);
write("jsonplaceholder/04-update.x360.yaml", `kind: request
name: Update post
seq: 4
request:
  method: PUT
  url: /posts/1
  body:
    type: json
    json: |
      {"id":1,"title":"updated","body":"explore","userId":1}
tests:
  - name: updated
    expression: res.status === 200
`);
request("jsonplaceholder", "05-delete.x360.yaml", "Delete post", 5, "DELETE", "/posts/1");

collection("dummyjson", "DummyJSON auth chain", "https://dummyjson.com");
write("dummyjson/01-login.x360.yaml", `kind: request
name: Login
seq: 1
request:
  method: POST
  url: /auth/login
  headers:
    - name: Content-Type
      value: application/json
  body:
    type: json
    json: |
      {"username":"emilys","password":"emilyspass"}
tests:
  - name: logged in
    expression: res.status === 200 && !!res.body.accessToken
extract:
  - name: accessToken
    from: body
    path: $.accessToken
`);
write("dummyjson/02-me.x360.yaml", `kind: request
name: Current user
seq: 2
request:
  method: GET
  url: /auth/me
  auth:
    type: bearer
    token: "{{accessToken}}"
tests:
  - name: authenticated
    expression: res.status === 200 && res.body.username === "emilys"
`);
write("dummyjson/03-page.x360.yaml", `kind: request
name: Paginated products
seq: 3
request:
  method: GET
  url: /products
  params:
    - name: limit
      value: "5"
    - name: skip
      value: "5"
tests:
  - name: page
    expression: res.status === 200 && res.body.products.length === 5
`);

collection("reqres", "ReqRes users", "https://reqres.in");
write("reqres/01-list.x360.yaml", `kind: request
name: List users
seq: 1
request:
  method: GET
  url: /api/users
  params:
    - name: page
      value: "2"
  headers:
    - name: x-api-key
      value: reqres-free-v1
tests:
  - name: page 2
    expression: res.status === 200 && res.body.page === 2
`);

collection("httpbin", "HTTP protocol checks", "https://httpbin.org");
for (const [i, method] of ["GET", "POST", "PUT", "PATCH", "DELETE"].entries()) {
  write(`httpbin/0${i + 1}-${method.toLowerCase()}.x360.yaml`, `kind: request
name: ${method}
seq: ${i + 1}
request:
  method: ${method}
  url: /${method.toLowerCase()}
  headers:
    - name: X-Rover
      value: "1"
tests:
  - name: echoed
    expression: res.status === 200
`);
}
write("httpbin/06-headers.x360.yaml", `kind: request
name: Headers and query
seq: 6
request:
  method: GET
  url: /get
  params:
    - name: q
      value: rover
  headers:
    - name: X-Trace
      value: abc
tests:
  - name: echoed header
    expression: res.status === 200 && res.body.headers["X-Trace"] === "abc"
`);
write("httpbin/07-cookies.x360.yaml", `kind: request
name: Set cookie
seq: 7
request:
  method: GET
  url: /cookies/set?session=rover
tests:
  - name: redirected or ok
    expression: res.status === 200
`);
write("httpbin/08-redirect.x360.yaml", `kind: request
name: Redirect
seq: 8
request:
  method: GET
  url: /redirect/1
tests:
  - name: followed
    expression: res.status === 200
`);
for (const [i, enc] of ["gzip", "deflate", "brotli"].entries()) {
  write(`httpbin/1${i}-` + enc + `.x360.yaml`, `kind: request
name: ${enc}
seq: ${10 + i}
request:
  method: GET
  url: /${enc}
tests:
  - name: decoded
    expression: res.status === 200
`);
}
write("httpbin/13-basic.x360.yaml", `kind: request
name: Basic auth
seq: 13
request:
  method: GET
  url: /basic-auth/user/passwd
  auth:
    type: basic
    username: user
    password: passwd
tests:
  - name: authorized
    expression: res.status === 200 && res.body.authenticated === true
`);
write("httpbin/14-digest.x360.yaml", `kind: request
name: Digest auth
seq: 14
request:
  method: GET
  url: /digest-auth/auth/user/passwd
  auth:
    type: digest
    username: user
    password: passwd
tests:
  - name: authorized
    expression: res.status === 200
`);
write("httpbin/15-bearer.x360.yaml", `kind: request
name: Bearer auth
seq: 15
request:
  method: GET
  url: /bearer
  auth:
    type: bearer
    token: rover-token
tests:
  - name: authorized
    expression: res.status === 200 && res.body.authenticated === true
`);
write("httpbin/16-status.x360.yaml", `kind: request
name: Status 418
seq: 16
request:
  method: GET
  url: /status/418
tests:
  - name: teapot
    expression: res.status === 418
`);
write("httpbin/17-delay.x360.yaml", `kind: request
name: Delay
seq: 17
request:
  method: GET
  url: /delay/1
  timeoutMs: 8000
tests:
  - name: delayed ok
    expression: res.status === 200
`);
write("httpbin/18-form.x360.yaml", `kind: request
name: Form urlencoded
seq: 18
request:
  method: POST
  url: /post
  body:
    type: form
    form:
      - name: rover
        value: "1"
tests:
  - name: form echoed
    expression: res.status === 200 && res.body.form.rover === "1"
`);
write("httpbin/19-xml.x360.yaml", `kind: request
name: Raw XML
seq: 19
request:
  method: POST
  url: /post
  body:
    type: raw
    rawContentType: application/xml
    raw: "<rover>ok</rover>"
tests:
  - name: xml echoed
    expression: res.status === 200 && String(res.body.data || "").includes("rover")
`);
write("httpbin/20-bytes.x360.yaml", `kind: request
name: Binary download
seq: 20
request:
  method: GET
  url: /bytes/32
tests:
  - name: bytes
    expression: res.status === 200
`);
write("httpbin/21-stream.x360.yaml", `kind: request
name: Stream
seq: 21
request:
  method: GET
  url: /stream/3
tests:
  - name: streamed
    expression: res.status === 200
`);
write("httpbin/22-unicode.x360.yaml", `kind: request
name: Unicode
seq: 22
request:
  method: GET
  url: /encoding/utf8
tests:
  - name: unicode
    expression: res.status === 200 && res.bodyText.length > 20
`);
write("httpbin/23-retry.x360.yaml", `kind: request
name: Rate limit status
seq: 23
request:
  method: GET
  url: /status/429
tests:
  - name: sees 429
    expression: res.status === 429
`);
write("httpbin/upload.txt", "rover upload\n");
write("httpbin/24-multipart.x360.yaml", `kind: request
name: Multipart upload
seq: 24
request:
  method: POST
  url: /post
  body:
    type: multipart
    multipart:
      - name: note
        type: text
        value: hello
      - name: file
        type: file
        src: upload.txt
tests:
  - name: uploaded
    expression: res.status === 200
`);

collection("graphql", "GraphQL", "https://countries.trevorblades.com");
write("graphql/01-countries.x360.yaml", `kind: request
name: Countries query
seq: 1
request:
  method: POST
  url: https://countries.trevorblades.com/
  body:
    type: graphql
    graphql:
      query: "query($code: ID!) { country(code: $code) { name capital } }"
      variables: '{"code":"BR"}'
tests:
  - name: brazil
    expression: res.status === 200 && res.body.data.country.name === "Brazil"
`);
write("graphql/02-error.x360.yaml", `kind: request
name: GraphQL error
seq: 2
request:
  method: POST
  url: https://rickandmortyapi.com/graphql
  body:
    type: graphql
    graphql:
      query: "{ notAField }"
tests:
  - name: error payload
    expression: res.status === 200 && Array.isArray(res.body.errors)
`);
write("graphql/03-rick.x360.yaml", `kind: request
name: Rick and Morty
seq: 3
request:
  method: POST
  url: https://rickandmortyapi.com/graphql
  body:
    type: graphql
    graphql:
      query: "query($id: ID!) { character(id: $id) { name } }"
      variables: '{"id":"1"}'
tests:
  - name: rick
    expression: res.status === 200 && res.body.data.character.name === "Rick Sanchez"
`);

collection("soap", "SOAP number conversion", "https://www.dataaccess.com");
write("soap/01-number.x360.yaml", `kind: request
name: Number to words
seq: 1
request:
  method: POST
  url: /webservicesserver/NumberConversion.wso
  headers:
    - name: Content-Type
      value: text/xml; charset=utf-8
    - name: SOAPAction
      value: ""
  body:
    type: raw
    rawContentType: text/xml; charset=utf-8
    raw: |
      <?xml version="1.0" encoding="utf-8"?>
      <soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
        <soap:Body>
          <NumberToWords xmlns="http://www.dataaccess.com/webservicesserver/">
            <ubiNum>12</ubiNum>
          </NumberToWords>
        </soap:Body>
      </soap:Envelope>
tests:
  - name: words
    expression: res.status === 200 && res.bodyText.toLowerCase().includes("twelve")
`);

collection("open-meteo", "Open-Meteo", "https://api.open-meteo.com");
request("open-meteo", "01-forecast.x360.yaml", "Forecast", 1, "GET", "/v1/forecast?latitude=52.52&longitude=13.41&current_weather=true");

collection("http2", "HTTP/2", "https://www.cloudflare.com");
write("http2/x360.collection.yaml", `kind: collection\nname: HTTP/2\nversion: 1\nbaseUrl: https://www.cloudflare.com\n`);
request("http2", "01-get.x360.yaml", "Cloudflare GET", 1, "GET", "/");

collection("postman-echo", "Postman Echo", "https://postman-echo.com");
request("postman-echo", "01-get.x360.yaml", "Echo GET", 1, "GET", "/get?rover=1");
write("postman-echo/02-basic.x360.yaml", `kind: request
name: Echo basic
seq: 2
request:
  method: GET
  url: /basic-auth
  auth:
    type: basic
    username: postman
    password: password
tests:
  - name: authorized
    expression: res.status === 200
`);

console.log("wrote", root);
