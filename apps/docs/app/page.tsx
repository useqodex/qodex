import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-20">
      <div className="space-y-6">
        <p className="text-sm font-semibold tracking-widest text-neutral-500">
          DEVELOPER INFRASTRUCTURE
        </p>

        <h1 className="text-5xl font-bold tracking-tight">Qodex</h1>

        <p className="max-w-2xl text-lg leading-8 text-neutral-600">
          Independent dependency management, update automation, risk intelligence, CI regression
          analysis, and code review.
        </p>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/getting-started"
            className="rounded-lg bg-black px-5 py-3 text-sm font-medium text-white"
          >
            Get started
          </Link>

          <a
            href="https://github.com"
            className="rounded-lg border border-neutral-300 px-5 py-3 text-sm font-medium"
          >
            GitHub
          </a>
        </div>
      </div>
    </main>
  );
}
