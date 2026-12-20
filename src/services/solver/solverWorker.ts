import type { AnonymizedStudent, GradeAssignmentPlan, GradePolicy } from '../../types/classBalance';
import { solveClassBalanceLocally, type SolverProgressEvent } from './localBalanceSolver';

export interface SolverWorkerRequest {
  type: 'RUN';
  students: AnonymizedStudent[];
  policy: GradePolicy;
  iterations: number;
  restarts: number;
}

export type SolverWorkerResponse =
  | { type: 'PROGRESS'; payload: SolverProgressEvent }
  | {
      type: 'DONE';
      payload: {
        feasible: boolean;
        conflictReasons: string[];
        suggestions: string[];
        plans: GradeAssignmentPlan[];
      };
    }
  | { type: 'ERROR'; message: string };

self.onmessage = (event: MessageEvent<SolverWorkerRequest>) => {
  const msg = event.data;
  if (msg.type !== 'RUN') return;

  try {
    const result = solveClassBalanceLocally(msg.students, msg.policy, {
      iterations: msg.iterations,
      restarts: msg.restarts,
      onProgress: (progress) => {
        const res: SolverWorkerResponse = { type: 'PROGRESS', payload: progress };
        self.postMessage(res);
      },
    });
    const done: SolverWorkerResponse = { type: 'DONE', payload: result };
    self.postMessage(done);
  } catch (err) {
    const fail: SolverWorkerResponse = {
      type: 'ERROR',
      message: err instanceof Error ? err.message : '워커 최적화 중 오류가 발생했습니다.',
    };
    self.postMessage(fail);
  }
};
