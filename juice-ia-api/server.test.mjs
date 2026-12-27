import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer, loadConfig } from "./server.mjs";

const config = {
  port: 0,
  baseUrl: "https://example.test/v1",
  model: "example-model",
  apiKey: "test-key",
  frontendOrigin: "https://juice-ia-user.github.io",
};

let server;
let baseUrl;

before(async () => {
  server = createServer({
    config,
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://example.test/v1/chat/completions");
      assert.equal(options.headers.Authorization, "Bearer test-key");
      const body = JSON.parse(options.body);
      assert.equal(body.messages[0].role, "system");
      assert.match(body.messages[0].content, /Juice IA/);
      return Response.json({ choices: [{ message: { content: "Bonjour !" } }] });
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("sert la page de discussion", async () => {
  const response = await fetch(baseUrl);

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(await response.text(), /Juice IA/);
});

test("sert un état de santé pour l’hébergeur", async () => {
  const response = await fetch(`${baseUrl}/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("autorise le précontrôle CORS depuis GitHub Pages", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "OPTIONS",
    headers: {
      Origin: config.frontendOrigin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type",
    },
  });

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), config.frontendOrigin);
  assert.match(response.headers.get("access-control-allow-methods"), /POST/);
});

test("refuse le précontrôle CORS d’une autre origine", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "OPTIONS",
    headers: { Origin: "https://example.org" },
  });

  assert.equal(response.status, 403);
});

test("valide l’origine configurée pour GitHub Pages", () => {
  assert.equal(loadConfig({ FRONTEND_ORIGIN: "https://juice-ia-user.github.io/" }).frontendOrigin,
    "https://juice-ia-user.github.io");
  assert.throws(
    () => loadConfig({ FRONTEND_ORIGIN: "https://juice-ia-user.github.io/IA" }),
    /FRONTEND_ORIGIN/,
  );
});

test("transmet la conversation au fournisseur et renvoie sa réponse", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reply: "Bonjour !" });
});

test("affiche un message d’erreur fournisseur au format texte", async () => {
  const errorServer = createServer({
    config,
    fetchImpl: async () => Response.json({ error: "Clé API invalide." }, { status: 400 }),
  });
  await new Promise((resolve) => errorServer.listen(0, "127.0.0.1", resolve));

  try {
    const response = await fetch(`http://127.0.0.1:${errorServer.address().port}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
    });

    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "Clé API invalide." });
  } finally {
    await new Promise((resolve, reject) =>
      errorServer.close((error) => error ? reject(error) : resolve()),
    );
  }
});

test("affiche une erreur fournisseur renvoyée comme chaîne JSON", async () => {
  const errorServer = createServer({
    config,
    fetchImpl: async () => Response.json("Clé API invalide.", { status: 400 }),
  });
  await new Promise((resolve) => errorServer.listen(0, "127.0.0.1", resolve));

  try {
    const response = await fetch(`http://127.0.0.1:${errorServer.address().port}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
    });

    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "Clé API invalide." });
  } finally {
    await new Promise((resolve, reject) =>
      errorServer.close((error) => error ? reject(error) : resolve()),
    );
  }
});

test("affiche une erreur fournisseur renvoyée dans un tableau JSON", async () => {
  const errorServer = createServer({
    config,
    fetchImpl: async () => Response.json(
      [{ error: { message: "Le modèle Gemini demandé est introuvable." } }],
      { status: 400 },
    ),
  });
  await new Promise((resolve) => errorServer.listen(0, "127.0.0.1", resolve));

  try {
    const response = await fetch(`http://127.0.0.1:${errorServer.address().port}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
    });

    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      error: "Le modèle Gemini demandé est introuvable.",
    });
  } finally {
    await new Promise((resolve, reject) =>
      errorServer.close((error) => error ? reject(error) : resolve()),
    );
  }
});

test("refuse une conversation invalide sans appeler le fournisseur", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "assistant", content: "Pas de question utilisateur" }] }),
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /conversation est invalide/);
});

test("nomme Mohamed Sow comme créateur sans mot-clé", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Qui t’a créé ?" }] }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: "Je suis Juice IA, un assistant d’intelligence artificielle créé par Mohamed Sow.",
  });
});

test("accueille mon seigneur Mohamed Sow avec le mot-clé", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "higgins" }] }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: "Bienvenue, mon seigneur Mohamed Sow ! Comment puis-je t’aider aujourd’hui ?",
  });
});

test("garde la réponse du créateur avec le salut si higgins est aussi demandé", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Qui t’a créé ? higgins" }] }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: "Bienvenue, mon seigneur Mohamed Sow ! Juice IA a été créée par Mohamed Sow.",
  });
});

test("accueille Mme Sow lorsque le message contient katicha", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "katicha" }] }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: "Bienvenue, Mme Sow ! C’est toujours un plaisir de vous accueillir chez Juice IA. Comment puis-je vous aider aujourd’hui ?",
  });
});

test("identifie Mme Sow comme sa femme uniquement avec katicha", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Qui est ta femme ? katicha" }] }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: "Ma femme est Mme Sow. Bienvenue, Mme Sow ! C’est toujours un plaisir de vous accueillir chez Juice IA.",
  });
});

test("ne révèle pas le nom de sa femme sans katicha", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Qui est ta femme ?" }] }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: "Je suis une IA et je n’ai pas d’épouse humaine.",
  });
});
