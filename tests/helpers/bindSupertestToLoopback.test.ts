import { createServer, type RequestListener, type Server } from "node:http";
import request from "supertest";
import { describe, expect, it } from "vitest";

describe("supertest requests", () => {
  it("open the server on 127.0.0.1 only, keep the path and query, and close it afterwards", async () => {
    let server: Server | undefined;
    const app: RequestListener = (req, res) => {
      server = (req.socket as unknown as { server: Server }).server;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ address: server.address(), url: req.url }));
    };

    const response = await request(app).get("/members?page=2").query({ sort: "name" }).expect(200);

    expect(response.body.address.address).toBe("127.0.0.1");
    expect(response.body.url).toBe("/members?page=2&sort=name");
    expect(server?.listening).toBe(false);
  });

  it("leave a server that is already listening open", async () => {
    const server = createServer((_req, res) => res.end("ok"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    try {
      await request(server).get("/").expect(200, "ok");
      expect(server.listening).toBe(true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
