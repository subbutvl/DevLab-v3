import { useCallback, useEffect, useRef, useState } from "react";
import { checkCommit, type CommitCheck } from "@/core/library/commitCheck";
import { getChanges, getDiff } from "@/lib/ipc/gitChanges";

/**
 * The secret check before a commit in `project`. While `question` isn't null, ask it and call `answer`.
 * A confirmation only counts for the content that was checked: it's checked again right
 * before the commit. Leaving the page means no.
 */
export function useCommitCheck(project: string) {
  const [question, setQuestion] = useState<CommitCheck | null>(null);
  const pending = useRef<((confirmed: boolean) => void) | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.(false);
      pending.current = null;
    };
  }, []);

  const answer = useCallback((confirmed: boolean) => {
    const resolve = pending.current;
    pending.current = null;
    setQuestion(null);
    resolve?.(confirmed);
  }, []);

  const check = useCallback(
    async (subject: string, body: string): Promise<boolean> => {
      const ask = (found: CommitCheck) =>
        new Promise<boolean>((resolve) => {
          if (!mounted.current) {
            resolve(false);
            return;
          }
          pending.current = resolve;
          setQuestion(found);
        });

      let confirmedKey: string | null = null;
      for (;;) {
        const found = await checkCommit(`${subject}\n\n${body}`, {
          getChanges: () => getChanges(project),
          getDiff: ({ path, original }) => getDiff(project, path, original, true),
        });
        if (found.findings.length === 0 && found.unchecked.length === 0) return true;
        if (found.key === confirmedKey) return true;
        if (!(await ask(found))) return false;
        confirmedKey = found.key;
      }
    },
    [project],
  );

  return { check, question, answer };
}
