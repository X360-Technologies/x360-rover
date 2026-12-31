export type Middleware<T> = (ctx: T, next: () => Promise<void>) => Promise<void>;

export async function runPipeline<T>(ctx: T, steps: Array<Middleware<T>>): Promise<void> {
  let index = -1;
  const dispatch = async (i: number): Promise<void> => {
    if (i <= index) throw new Error("Pipeline next() called twice");
    index = i;
    const step = steps[i];
    if (!step) return;
    await step(ctx, () => dispatch(i + 1));
  };
  await dispatch(0);
}
