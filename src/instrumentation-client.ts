import { z } from "zod";

// The CSP forbids eval; stop Zod from probing for it (the probe is reported as a violation).
z.config({ jitless: true });
