import type { Server } from "node:http";
import request from "supertest";

/**
 * supertest opens its server on every address but sends the request to 127.0.0.1.
 * macOS can hand it a port that another program already holds on 127.0.0.1 only,
 * and that program then answers the test. Opening the server on 127.0.0.1 itself
 * means the system never picks a port that is taken there.
 *
 * Loaded as a setup file by both vitest configs, so tests keep using request(app).
 */
const HOST = "127.0.0.1";

type SupertestRequest = {
  app: Server | string;
  url: string;
  _server?: Server;
  serverAddress(app: Server, path: string): string;
  end(callback?: (error: unknown, response?: unknown) => void): SupertestRequest;
};

const supertestRequest = (request as unknown as { Test: { prototype: SupertestRequest } }).Test.prototype;
const { serverAddress, end } = supertestRequest;

// Called while the request is being built. Binding to a host is not instant, so the
// real port is filled in by end(), just before the request is sent.
supertestRequest.serverAddress = function (app, path) {
  return app.address() ? serverAddress.call(this, app, path) : `http://${HOST}:0${path}`;
};

supertestRequest.end = function (callback) {
  const server = this.app;

  if (typeof server === "string" || server.address()) {
    return end.call(this, callback);
  }

  const failToOpen = (error: Error) => callback?.(error);
  server.once("error", failToOpen);
  server.listen(0, HOST, () => {
    server.off("error", failToOpen);
    this._server = server; // supertest closes this one after the response
    this.url = serverAddress.call(this, server, this.url.slice(`http://${HOST}:0`.length));
    end.call(this, callback);
  });

  return this;
};
