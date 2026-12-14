import type { Request, Response } from "./protocol";
import { processRequest } from "./session";

export function createQueue(reply: (response: Response) => void) {
  let queue = Promise.resolve();
  return (request: Request) => {
    queue = queue
      .then(() => processRequest(request))
      .then(reply)
      .catch((error: unknown) => {
        console.error(error);
        try {
          reply({ type: "error", code: "worker", details: [] });
        } catch (failure) {
          console.error(failure);
        }
      });
    return queue;
  };
}
