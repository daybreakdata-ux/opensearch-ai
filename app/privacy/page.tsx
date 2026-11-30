import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — OpenSearch",
  description:
    "Privacy policy for OpenSearch by Daybreak Digital — what the app collects and how it is used.",
};

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-white text-neutral-900 dark:bg-black dark:text-neutral-200">
      <div className="mx-auto max-w-2xl px-6 py-16">
        <h1 className="text-3xl font-bold text-neutral-900 dark:text-white">Privacy Policy</h1>
        <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
          OpenSearch by Daybreak Digital — last updated November 30, 2026.
        </p>

        <section className="mt-10">
          <h2 className="text-xl font-semibold text-neutral-900 dark:text-white">What OpenSearch is</h2>
          <p className="mt-2 leading-relaxed">
            OpenSearch is a personalised AI search engine. You sign in with
            Google, ask questions, and it searches the web and answers using
            what it knows about you from your past conversations.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-xl font-semibold text-neutral-900 dark:text-white">What we collect</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 leading-relaxed">
            <li>
              <strong className="text-neutral-900 dark:text-white">Your Google account:</strong> your
              name, email address, and profile picture, provided by Google
              when you sign in. This is how we know who you are.
            </li>
            <li>
              <strong className="text-neutral-900 dark:text-white">Your searches and chats:</strong>{" "}
              the questions you ask and the answers you receive, so the app can
              remember context and improve its answers for you.
            </li>
            <li>
              <strong className="text-neutral-900 dark:text-white">Memories:</strong> facts the app
              learns from your conversations, stored so it can personalise
              future answers.
            </li>
          </ul>
        </section>

        <section className="mt-8">
          <h2 className="text-xl font-semibold text-neutral-900 dark:text-white">Third-party services</h2>
          <p className="mt-2 leading-relaxed">
            OpenSearch uses a small number of services to work: Google for
            sign-in, Tavily for web search, Google Gemini for AI answers, and
            Supermemory for storing memories. Your data is sent to those
            services only as needed to provide the features you use. Each has
            its own privacy policy.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-xl font-semibold text-neutral-900 dark:text-white">What we do not do</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 leading-relaxed">
            <li>We do not sell your personal information to anyone.</li>
            <li>We do not show advertising, and we do not share your data with advertisers.</li>
            <li>We do not use your conversations to train AI models.</li>
          </ul>
        </section>

        <section className="mt-8">
          <h2 className="text-xl font-semibold text-neutral-900 dark:text-white">Deleting your data</h2>
          <p className="mt-2 leading-relaxed">
            You can delete your memories from inside the app. To delete your
            account and all data associated with it, email{" "}
            <a
              className="text-neutral-900 underline dark:text-white"
              href="mailto:daybreakdata@gmail.com"
            >
              daybreakdata@gmail.com
            </a>{" "}
            and we will remove it.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-xl font-semibold text-neutral-900 dark:text-white">Changes</h2>
          <p className="mt-2 leading-relaxed">
            If this policy changes, the date above will be updated. Questions
            about this policy can be sent to{" "}
            <a
              className="text-neutral-900 underline dark:text-white"
              href="mailto:daybreakdata@gmail.com"
            >
              daybreakdata@gmail.com
            </a>
            .
          </p>
        </section>

        <p className="mt-12 text-sm text-neutral-500 dark:text-neutral-500">
          <a className="underline" href="/">
            Back to OpenSearch
          </a>
        </p>
      </div>
    </main>
  );
}
