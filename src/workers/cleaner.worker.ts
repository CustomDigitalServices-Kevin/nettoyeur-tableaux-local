import type { Request, Response } from "./protocol";
import { createQueue } from "./queue";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const reply = (response: Response) => {
  scope.postMessage(response);
};
const enqueue = createQueue(reply);

scope.onmessage = ({ data }: MessageEvent<Request>) => {
  void enqueue(data);
};
reply({ type: "ready" });
