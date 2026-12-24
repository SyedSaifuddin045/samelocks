import { parentPort, workerData } from 'node:worker_threads'
import { quickCheck } from './index.ts'

// Each simulated database may use at most 512 MB, so SQL that asks for more gets an error and the server keeps its memory.
const PAGES = 8192, Memory = WebAssembly.Memory
WebAssembly.Memory = class extends Memory { constructor(d: WebAssembly.MemoryDescriptor) { super(d.maximum && d.initial <= PAGES ? { ...d, maximum: Math.min(d.maximum, PAGES) } : d) } }

// SQL that tries to start a program sometimes crashes the simulated database, with no message. Then nothing was checked.
try { parentPort!.postMessage({ done: await quickCheck(workerData) }) }
catch (e) { parentPort!.postMessage({ failed: (e as Error)?.message || 'The simulated database crashed, so the check stopped. Nothing was proved either way.' }) }
