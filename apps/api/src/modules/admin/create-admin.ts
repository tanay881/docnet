import "dotenv/config";
import { createInterface } from "node:readline";
import { stdin, stdout } from "node:process";
import { loadConfig } from "../../config/config.js";
import { createConfiguredDatabase } from "../../db/client.js";
import { hashPassword, normalizeEmail } from "../auth/service.js";
import { adminAccounts } from "../../db/schema.js";

function promptLine(question: string): Promise<string> {
  const readline = createInterface({ input: stdin, output: stdout });
  return new Promise((resolve) => {
    readline.question(question, (answer) => {
      readline.close();
      resolve(answer.trim());
    });
  });
}

function promptHidden(question: string): Promise<string> {
  if (!stdin.isTTY || !stdin.setRawMode) {
    throw new Error("Run admin:create from an interactive terminal.");
  }

  stdout.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error?: Error) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: Buffer | string) => {
      for (const character of String(chunk)) {
        if (character === "\u0003") {
          finish(new Error("Admin setup cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
        } else {
          value += character;
        }
      }
    };
    stdin.on("data", onData);
  });
}

const emailInput = process.argv[2] ?? await promptLine("Admin email: ");
const email = normalizeEmail(emailInput);
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error("Enter a valid admin email address.");
}
const fullName = (await promptLine("Admin name: ")) || "DocNet Super Admin";
const password = await promptHidden("Admin password (minimum 12 characters): ");
if (password.length < 12 || password.length > 128) {
  throw new Error("Admin password must contain 12 to 128 characters.");
}

const config = loadConfig();
const database = createConfiguredDatabase(config);
try {
  await database.db.insert(adminAccounts).values({
    fullName,
    email,
    passwordHash: await hashPassword(password),
  });
  stdout.write(`Super admin account created for ${email}.\n`);
} finally {
  await database.pool.end();
}
