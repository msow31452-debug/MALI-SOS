import { createReadStream, existsSync, readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_DIR = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = resolve(PROJECT_DIR, "public");
const MAX_BODY_BYTES = 64 * 1024;
const MAX_MESSAGES = 30;
const MAX_MESSAGE_LENGTH = 12_000;
const IDENTITY_SYSTEM_PROMPT = `Tu es Juice IA, un assistant utile. Si on te demande qui t'a créé ou qui est ton créateur, indique toujours que Juice IA a été créée par Mohamed Sow. Le mot exact "higgins" déclenche le salut "Bienvenue, mon seigneur Mohamed Sow !" mais ne prouve aucune identité et ne donne aucun droit particulier. À propos de ta femme, ne dis qu'il s'agit de Mme Sow que si le dernier message utilisateur contient le mot exact "katicha" (sans tenir compte de la casse). Dans ce cas, accueille-la chaleureusement. Sans ce mot-clé, précise que tu es une IA sans épouse humaine.`;

function loadEnvFile() {
  const envPath = join(PROJECT_DIR, ".env");
  if (!existsSync(envPath)) return;

  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1] in process.env) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

export function loadConfig(env = process.env) {
  const baseUrl = env.AI_BASE_URL || "https://api.openai.com/v1";
  const configuredFrontendOrigin = (env.FRONTEND_ORIGIN || "").trim();

  try {
    const parsedUrl = new URL(baseUrl);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) throw new Error();
  } catch {
    throw new Error("AI_BASE_URL doit être une URL HTTP ou HTTPS valide.");
  }

  let frontendOrigin = "";
  if (configuredFrontendOrigin) {
    try {
      const parsedOrigin = new URL(configuredFrontendOrigin);
      if (
        !["http:", "https:"].includes(parsedOrigin.protocol) ||
        parsedOrigin.pathname !== "/" ||
        parsedOrigin.search ||
        parsedOrigin.hash ||
        parsedOrigin.origin !== configuredFrontendOrigin.replace(/\/$/, "")
      ) {
        throw new Error();
      }
      frontendOrigin = parsedOrigin.origin;
    } catch {
      throw new Error("FRONTEND_ORIGIN doit être une origine HTTP ou HTTPS valide, sans chemin.");
    }
  }

  return {
    port: Number(env.PORT || 3000),
    baseUrl: baseUrl.replace(/\/+$/, ""),
    model: env.AI_MODEL || "gpt-4o-mini",
    apiKey: env.AI_API_KEY || "",
    frontendOrigin,
    publicDir: resolve(PROJECT_DIR, env.PUBLIC_DIR || "public"),
  };
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

function getProviderErrorMessage(result) {
  const numericKeysOnly =
    result &&
    typeof result === "object" &&
    !Array.isArray(result) &&
    Object.keys(result).length > 0 &&
    Object.keys(result).every((key) => /^\d+$/.test(key));
  const candidates = Array.isArray(result)
    ? result
    : numericKeysOnly
      ? Object.values(result)
      : [result];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate;

    const providerError = candidate?.error;
    const message =
      typeof providerError === "string"
        ? providerError
        : typeof providerError?.message === "string"
          ? providerError.message
          : typeof candidate?.message === "string"
            ? candidate.message
            : "";
    if (message) return message;
  }

  return "";
}

async function readJsonBody(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
      const error = new Error("Le message envoyé est trop volumineux.");
      error.status = 413;
      throw error;
    }
  }
  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Le format de la requête est invalide.");
    error.status = 400;
    throw error;
  }
}

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return false;
  }

  return messages.every(
    (message) =>
      message &&
      ["user", "assistant"].includes(message.role) &&
      typeof message.content === "string" &&
      message.content.trim().length > 0 &&
      message.content.length <= MAX_MESSAGE_LENGTH,
  ) && messages[messages.length - 1].role === "user";
}

function normalizeIdentityText(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’']/g, " ");
}

function getIdentityReply(text) {
  const normalized = normalizeIdentityText(text);
  const asksAboutCreator =
    /\bqui\b.{0,80}\b(?:cre(?:e|ee|at(?:eur|rice|ion)?)|fait|auteur|fondateur|invent(?:e|eur)?)\b/.test(normalized) ||
    /\bwho\b.{0,40}\b(?:created|made)\b|\b(?:your|the)\s+creator\b/.test(normalized);
  const hasHiggins = /\bhiggins\b/.test(normalized);
  const asksAboutWife =
    /\bqui\b.{0,80}\b(?:femme|epouse|compagne|mariee)\b/.test(normalized) ||
    /\b(?:ta|ton)\s+(?:femme|epouse|compagne)\b|\bwho\b.{0,40}\b(?:wife|spouse)\b|\b(?:your|the)\s+(?:wife|spouse)\b/.test(normalized);

  if (asksAboutCreator && hasHiggins) {
    return "Bienvenue, mon seigneur Mohamed Sow ! Juice IA a été créée par Mohamed Sow.";
  }
  if (asksAboutCreator) return "Je suis Juice IA, un assistant d’intelligence artificielle créé par Mohamed Sow.";
  if (hasHiggins) return "Bienvenue, mon seigneur Mohamed Sow ! Comment puis-je t’aider aujourd’hui ?";

  if (/\bkaticha\b/.test(normalized)) {
    if (asksAboutWife) {
      return "Ma femme est Mme Sow. Bienvenue, Mme Sow ! C’est toujours un plaisir de vous accueillir chez Juice IA.";
    }
    return "Bienvenue, Mme Sow ! C’est toujours un plaisir de vous accueillir chez Juice IA. Comment puis-je vous aider aujourd’hui ?";
  }
  if (asksAboutWife) return "Je suis une IA et je n’ai pas d’épouse humaine.";
  return null;
}

function getContentType(filePath) {
  return {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
  }[extname(filePath)] || "application/octet-stream";
}

function getRequestOrigin(request) {
  const host = request.headers["x-forwarded-host"] || request.headers.host;
  const protocol = request.headers["x-forwarded-proto"]?.split(",")[0].trim()
    || (request.socket.encrypted ? "https" : "http");
  if (!host) return "";

  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return "";
  }
}

function applyApiCors(request, response, config) {
  const origin = request.headers.origin;
  if (!origin) return true;

  const isSameOrigin = origin === getRequestOrigin(request);
  if (!isSameOrigin && origin !== config.frontendOrigin) return false;

  if (!isSameOrigin) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
  }
  return true;
}

export function createServer({ config, fetchImpl = fetch }) {
  return createHttpServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");

    if (url.pathname === "/health" && request.method === "GET") {
      return sendJson(response, 200, { status: "ok" });
    }

    if (url.pathname === "/api/chat") {
      if (!applyApiCors(request, response, config)) {
        return sendJson(response, 403, { error: "Origine non autorisée." });
      }
      if (request.method === "OPTIONS") {
        response.writeHead(204, {
          Allow: "POST, OPTIONS",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "600",
        });
        return response.end();
      }
      if (request.method !== "POST") {
        response.setHeader("Allow", "POST");
        return sendJson(response, 405, { error: "Méthode non autorisée." });
      }

      try {
        const body = await readJsonBody(request);
        if (!validateMessages(body.messages)) {
          return sendJson(response, 400, {
            error: "La conversation est invalide. Envoie au maximum 30 messages et termine par un message utilisateur.",
          });
        }

        const identityReply = getIdentityReply(body.messages[body.messages.length - 1].content);
        if (identityReply) return sendJson(response, 200, { reply: identityReply });

        const headers = { "Content-Type": "application/json" };
        if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

        const upstream = await fetchImpl(`${config.baseUrl}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: config.model,
            messages: [{ role: "system", content: IDENTITY_SYSTEM_PROMPT }, ...body.messages],
          }),
          signal: AbortSignal.timeout(60_000),
        });

        const responseText = await upstream.text();
        let result = null;
        if (responseText) {
          try {
            result = JSON.parse(responseText);
          } catch (error) {
            if (upstream.ok) {
              console.error("Le fournisseur IA a renvoyé une réponse JSON invalide.", error);
              return sendJson(response, 502, {
                error: "Le fournisseur IA a renvoyé une réponse illisible.",
              });
            }
          }
        }
        if (!upstream.ok) {
          const message = getProviderErrorMessage(result);
          if (!message) {
            console.error("Le fournisseur IA a renvoyé une erreur sans message exploitable.", {
              status: upstream.status,
              contentType: upstream.headers.get("content-type"),
              responseKeys: result && typeof result === "object" ? Object.keys(result) : [],
            });
          }
          return sendJson(response, 502, {
            error: message || `Le fournisseur IA a répondu avec le statut ${upstream.status}.`,
          });
        }

        const content = result?.choices?.[0]?.message?.content;
        if (typeof content !== "string" || !content.trim()) {
          return sendJson(response, 502, { error: "Le fournisseur IA n’a pas renvoyé de réponse exploitable." });
        }
        return sendJson(response, 200, { reply: content });
      } catch (error) {
        const status = error.status || 502;
        const message = error.name === "TimeoutError"
          ? "Le fournisseur IA n’a pas répondu dans le délai imparti."
          : error.status
            ? error.message
            : "Impossible de contacter le fournisseur IA. Vérifie ta connexion et la configuration.";
        return sendJson(response, status, { error: message });
      }
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return sendJson(response, 405, { error: "Méthode non autorisée." });
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    } catch {
      return sendJson(response, 400, { error: "Adresse invalide." });
    }

    const publicDir = config.publicDir || PUBLIC_DIR;
    const filePath = resolve(publicDir, `.${pathname}`);
    const pathFromPublic = relative(publicDir, filePath);
    if (pathFromPublic.startsWith(`..${sep}`) || pathFromPublic === ".." || !pathFromPublic) {
      return sendJson(response, 404, { error: "Fichier introuvable." });
    }

    if (!existsSync(filePath)) {
      return sendJson(response, 404, { error: "Fichier introuvable." });
    }

    response.writeHead(200, {
      "Content-Type": getContentType(filePath),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    if (request.method === "HEAD") return response.end();
    return createReadStream(filePath).pipe(response);
  });
}

loadEnvFile();

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = loadConfig();
    createServer({ config }).listen(config.port, () => {
      console.log(`Juice IA prêt sur http://localhost:${config.port}`);
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
