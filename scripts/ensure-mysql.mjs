// Makes sure the local MySQL/MariaDB server is up before the dev stack starts.
//
// The shop machines already run MySQL as a service, so this only acts when nothing listens on
// the configured port (for example after the cloud sandbox was paused and resumed). It never
// creates or imports anything: the databases come from `databases/*.sql` (see README).

import net from "node:net";
import { execFile } from "node:child_process";

const HOST = process.env.DB_HOST || "127.0.0.1";
const PORT = Number(process.env.DB_PORT) || 3306;
const WAIT_MS = 25000;
const STEP_MS = 500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isListening = () =>
  new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port: PORT });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(1500, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });

const run = (command, args) =>
  new Promise((resolve) => {
    execFile(command, args, { timeout: 20000 }, (error) => resolve(!error));
  });

const candidates = [
  ["sudo", ["service", "mariadb", "start"]],
  ["sudo", ["service", "mysql", "start"]],
  ["sudo", ["systemctl", "start", "mysql"]],
  ["sudo", ["systemctl", "start", "mariadb"]],
];

const main = async () => {
  if (await isListening()) return;

  console.log(`[mysql] nothing on ${HOST}:${PORT}, trying to start the database service...`);
  for (const [command, args] of candidates) {
    await run(command, args);
    if (await isListening()) break;
  }

  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    if (await isListening()) {
      console.log(`[mysql] ready on ${HOST}:${PORT}`);
      return;
    }
    await sleep(STEP_MS);
  }

  console.warn(
    `[mysql] could not reach ${HOST}:${PORT}. Install / start MySQL or MariaDB, import ` +
      "databases/products_manager.sql and databases/bricojamal.sql, then rerun `bun run dev`.",
  );
};

await main();
process.exit(0);
