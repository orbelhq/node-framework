import * as thread from 'node:worker_threads';

import { answerOn } from './sqlite-file.ts';

// The thread of a file of SQLite: a slow query holds it, and not the server.
thread.parentPort?.on('message', answerOn(thread.parentPort, String(thread.workerData)));
