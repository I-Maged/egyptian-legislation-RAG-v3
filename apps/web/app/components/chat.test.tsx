import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import userEvent from "@testing-library/user-event";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ChatRequestError,
  fetchConversation,
  fetchConversations,
  sendChatMessage,
} from "@/lib/api";
import type { SessionUser } from "@/lib/auth/types";
import {
  CHAT_QUERY_COUNTER_THRESHOLD,
  CHAT_QUERY_TOO_LONG_MESSAGE,
  MAX_CHAT_QUERY_LENGTH,
} from "@/lib/chat-limits";

import Chat from "./chat";
import NavbarDefault, { NavbarProvider } from "./navbar";
import Sidebar from "./sidebar";
import { announceDrawerOpened } from "./ui-events";
import { UserProvider } from "./user-provider";

const Navbar = NavbarDefault;

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();

  return {
    ...actual,
    useRouter: () => ({ push: pushMock }),
  };
});

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();

  return {
    ...actual,
    sendChatMessage: vi.fn(),
    fetchConversation: vi.fn(),
    fetchConversations: vi.fn(),
    deleteConversation: vi.fn(),
  };
});

const mockedSendChatMessage = vi.mocked(sendChatMessage);
const mockedFetchConversation = vi.mocked(fetchConversation);
const mockedFetchConversations = vi.mocked(fetchConversations);

const signedInUser: SessionUser = {
  id: "user-1",
  email: "ali@example.com",
  name: "علي",
  role: "USER",
};

const citation = {
  id: "[1]",

  chunkId: "chunk-1",

  lawName: "قانون العمل",

  lawNumber: "148",

  year: "2019",

  articleNumber: "35",

  articleTitle: "إنهاء عقد العمل",

  text: "النص الكامل للمادة 35.",

  sourceFile: "labour-law-148-2019.pdf",

  pageStart: 10,

  pageEnd: 11,
};

function mockResponse(overrides: Partial<{
  answer: string;
  citations: typeof citation[];
  citationsDegraded: boolean;
  droppedCitationCount: number;
  droppedCitationIds: string[];
}> = {}) {
  mockedSendChatMessage.mockResolvedValue({
    answer: overrides.answer ?? "وفقًا لـ [1]، يحدد القانون ذلك.",
    citations: overrides.citations ?? [citation],
    citationsDegraded: overrides.citationsDegraded ?? false,
    droppedCitationCount: overrides.droppedCitationCount ?? 0,
    droppedCitationIds: overrides.droppedCitationIds ?? [],
    generation: { model: "test-model", durationMs: 10 },
  });
}

async function askQuestion(question: string) {
  const user = userEvent.setup();

  await user.type(
    screen.getByLabelText("السؤال القانوني"),
    `${question}{Enter}`,
  );

  return user;
}

describe("Chat citation modal", () => {
  beforeEach(() => {
    pushMock.mockClear();
    mockedSendChatMessage.mockReset();
    mockedFetchConversation.mockReset();
    mockedFetchConversations.mockReset().mockResolvedValue([]);
  });

  it("does not render the modal initially", () => {
    render(<Chat />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders an inline citation marker as a clickable badge", async () => {
    mockResponse();

    render(<Chat />);

    await askQuestion("ما هي شروط إنهاء عقد العمل؟");

    const badge = await screen.findByRole("button", { name: "[1]" });

    expect(badge).toHaveClass("citation-badge");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens a modal with metadata and full source text when the badge is clicked", async () => {
    mockResponse();

    const user = await (async () => {
      render(<Chat />);

      return askQuestion("ما هي شروط إنهاء عقد العمل؟");
    })();

    const badge = await screen.findByRole("button", { name: "[1]" });

    await user.click(badge);

    const dialog = screen.getByRole("dialog", {
      name: "المصدر [1]",
    });

    expect(dialog).toHaveTextContent(
      "قانون العمل رقم 148 لسنة 2019 · المادة 35 · الصفحات 10-11",
    );

    expect(screen.getByText("إنهاء عقد العمل")).toBeInTheDocument();

    expect(screen.getByText("labour-law-148-2019.pdf")).toBeInTheDocument();

    expect(screen.getByText("النص الكامل للمادة 35.")).toBeInTheDocument();
  });

  it("leaves unmatched citation markers as plain text", async () => {
    mockResponse({
      answer: "وفقًا للمادة [7]، لا يوجد نص مطابق.",
      citations: [],
    });

    render(<Chat />);

    await askQuestion("سؤال بلا مصادر");

    await screen.findByText(/لا يوجد نص مطابق/);

    expect(screen.queryByRole("button", { name: "[7]" })).not
      .toBeInTheDocument();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the modal via the close button", async () => {
    mockResponse();

    const user = await (async () => {
      render(<Chat />);

      return askQuestion("سؤال");
    })();

    await user.click(await screen.findByRole("button", { name: "[1]" }));

    await user.click(screen.getByRole("button", { name: "إغلاق" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the modal via the Escape key", async () => {
    mockResponse();

    const user = await (async () => {
      render(<Chat />);

      return askQuestion("سؤال");
    })();

    await user.click(await screen.findByRole("button", { name: "[1]" }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the modal via a backdrop click", async () => {
    mockResponse();

    const user = await (async () => {
      render(<Chat />);

      return askQuestion("سؤال");
    })();

    await user.click(await screen.findByRole("button", { name: "[1]" }));

    const overlay = document.querySelector(".citation-overlay");

    expect(overlay).not.toBeNull();

    fireEvent.click(overlay as Element);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the citation modal when the drawer opens", async () => {
    mockResponse();

    const user = await (async () => {
      render(<Chat />);

      return askQuestion("سؤال");
    })();

    await user.click(await screen.findByRole("button", { name: "[1]" }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();

    act(() => {
      announceDrawerOpened();
    });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("badges an annotated citation and never uses the annotation as metadata", async () => {
    const user = userEvent.setup();

    mockResponse({
      answer: "المادة [1، المادة 999] تنص على ما يلي.",
      citations: [{ ...citation, articleNumber: "241", articleTitle: "التعريف" }],
    });

    render(<Chat />);
    await askQuestion("سؤال عن المادة 241");

    const badge = await screen.findByRole("button", { name: "[1]" });

    expect(screen.queryByText(/المادة 999/)).not.toBeInTheDocument();
    expect(document.querySelector(".sources")).toHaveTextContent("المادة 241");
    expect(document.querySelector(".sources")).not.toHaveTextContent("999");

    await user.click(badge);

    const dialog = screen.getByRole("dialog");

    expect(dialog).toHaveTextContent("المادة 241");
    expect(dialog).not.toHaveTextContent("999");
  });

  it("warns in development when the annotation names a different article", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    mockResponse({
      answer: "المادة [1، المادة 999] تنص على ما يلي.",
      citations: [{ ...citation, articleNumber: "241" }],
    });

    render(<Chat />);
    await askQuestion("سؤال عن مادة");
    await screen.findByRole("button", { name: "[1]" });

    expect(warn).toHaveBeenCalledWith(
      "[citation] annotation disagrees with resolved source",
      expect.objectContaining({
        id: "[1]",
        annotation: "المادة 999",
        articleNumber: "241",
      }),
    );

    warn.mockRestore();
    vi.unstubAllEnvs();
  });

  it("badges Arabic-Indic citation digits as [1]", async () => {
    mockResponse({ answer: "الحكم في [١]." });

    render(<Chat />);
    await askQuestion("سؤال");

    expect(await screen.findByRole("button", { name: "[1]" })).toBeInTheDocument();
  });

  it("leaves an out-of-range [9] as plain text", async () => {
    mockResponse({ answer: "الحكم في [9] غير متاح.", citations: [] });

    render(<Chat />);
    await askQuestion("سؤال");

    await screen.findByText(/الحكم في \[9\] غير متاح/);

    expect(screen.queryByRole("button", { name: "[9]" })).not
      .toBeInTheDocument();
  });

  it("skips recovery entirely for a 4xx failure", async () => {
    mockedSendChatMessage.mockRejectedValue(
      new ChatRequestError(400, "طلب غير صالح"),
    );

    render(<Chat />);
    await askQuestion("سؤال");

    expect(await screen.findByText("طلب غير صالح")).toBeInTheDocument();
    expect(mockedFetchConversations).not.toHaveBeenCalled();
    expect(mockedFetchConversation).not.toHaveBeenCalled();
  });
});

describe("Chat conversation history", () => {
  const sidebarConversations = [
    {
      id: "conv-9",
      title: "سؤال سابق",
      messageCount: 2,
      createdAt: "2026-08-01T10:00:00.000Z",
      updatedAt: "2026-08-02T10:00:00.000Z",
    },
  ];

  async function renderWithHistory() {
    const rendered = render(
      <UserProvider initialUser={signedInUser}>
        <NavbarProvider>
          <Navbar />
          <Sidebar />
          <Chat />
        </NavbarProvider>
      </UserProvider>,
    );

    // The history lives in the drawer, so open it before interacting.
    await userEvent.setup().click(screen.getByRole("button", { name: "القائمة" }));

    return rendered;
  }

  beforeEach(() => {
    pushMock.mockClear();
    mockedSendChatMessage.mockReset();
    mockedFetchConversation.mockReset();
    mockedFetchConversations.mockReset();
  });

  it("loads and displays both user and assistant messages when a conversation is clicked", async () => {
    mockedFetchConversations.mockResolvedValue(sidebarConversations);

    mockedFetchConversation.mockResolvedValue({
      id: "conv-9",
      title: "سؤال سابق",
      messages: [
        {
          id: "msg-1",
          role: "USER" as const,
          content: "ما هي مدة الإخطار؟",
          createdAt: "2026-08-01T10:00:00.000Z",
        },
        {
          id: "msg-2",
          role: "ASSISTANT" as const,
          content: "المادة [1] تحدد المدة.",
          createdAt: "2026-08-01T10:00:05.000Z",
        },
      ],
    });

    const user = userEvent.setup();

    await renderWithHistory();

    await user.click(await screen.findByText("سؤال سابق"));

    expect(mockedFetchConversation).toHaveBeenCalledWith("conv-9");

    expect(await screen.findByText("ما هي مدة الإخطار؟")).toBeInTheDocument();

    expect(screen.getByText("المادة [1] تحدد المدة.")).toBeInTheDocument();
  });

  it("exposes a single named history landmark inside the drawer", async () => {
    mockedFetchConversations.mockResolvedValue(sidebarConversations);

    await renderWithHistory();
    await screen.findByText("سؤال سابق");

    expect(
      screen.getAllByRole("complementary", { name: "سجل المحادثات" }),
    ).toHaveLength(1);
    expect(
      screen.queryByRole("region", { name: "سجل المحادثات" }),
    ).not.toBeInTheDocument();
  });

  it("resets the active selection when starting a new chat", async () => {
    mockedFetchConversations.mockResolvedValue(sidebarConversations);

    mockedFetchConversation.mockResolvedValue({
      id: "conv-9",
      title: "سؤال سابق",
      messages: [
        {
          id: "msg-1",
          role: "USER" as const,
          content: "رسالة قديمة",
          createdAt: "2026-08-01T10:00:00.000Z",
        },
      ],
    });

    const user = userEvent.setup();

    await renderWithHistory();

    await user.click(await screen.findByText("سؤال سابق"));

    expect(await screen.findByText("رسالة قديمة")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "القائمة" }));
    await user.click(screen.getByRole("button", { name: "محادثة جديدة" }));

    await waitFor(() => {
      expect(screen.queryByText("رسالة قديمة")).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "القائمة" }));

    const list = screen.getByRole("list");

    const activeItem = within(list)
      .getAllByRole("button", { name: /سؤال سابق/ })
      .find((button) => button.classList.contains("sidebar-item"));

    expect(activeItem).toBeDefined();

    expect(activeItem).not.toHaveClass("sidebar-item--active");
  });

  it("refreshes the sidebar list after the first exchange of a new chat", async () => {
    mockedFetchConversations.mockResolvedValue([]);

    mockedSendChatMessage.mockResolvedValue({
      conversationId: "conv-new",
      answer: "إجابة.",
      citations: [],
      generation: { model: "test-model", durationMs: 10 },
    });

    await renderWithHistory();

    await askQuestion("سؤال أول");

    await screen.findByText("إجابة.");

    await waitFor(() => {
      expect(mockedSendChatMessage).toHaveBeenCalledWith(
        "سؤال أول",
        undefined,
      );
    });

    await waitFor(() => {
      expect(mockedFetchConversations).toHaveBeenCalledTimes(2);
    });
  });

  it("re-renders citations after loading a stored conversation", async () => {
    const user = userEvent.setup();

    mockedFetchConversations.mockResolvedValue(sidebarConversations);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-9",
      title: "سؤال سابق",
      messages: [
        {
          id: "msg-1",
          role: "USER" as const,
          content: "ما هي المدة؟",
          createdAt: "2026-08-01T10:00:00.000Z",
        },
        {
          id: "msg-2",
          role: "ASSISTANT" as const,
          content: "المادة [1، المادة 999] تحدد المدة.",
          createdAt: "2026-08-01T10:00:05.000Z",
          citations: [{ ...citation, articleNumber: "241" }],
        },
      ],
    });

    await renderWithHistory();
    await user.click(await screen.findByText("سؤال سابق"));

    const badge = await screen.findByRole("button", { name: "[1]" });

    expect(document.querySelector(".sources")).toHaveTextContent("المادة 241");
    expect(screen.queryByText(/المادة 999/)).not.toBeInTheDocument();

    await user.click(badge);

    expect(
      screen.getByRole("dialog", { name: "المصدر [1]" }),
    ).toHaveTextContent("المادة 241");
  });

  it("recovers a saved answer after an empty 504 via the recency fallback", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const query = "سؤال بعد تعطل الاتصال";
    // The fallback window starts at request time, which is a few ms later.
    const now = new Date(Date.now() + 10_000).toISOString();

    mockedFetchConversations.mockResolvedValue([
      {
        id: "conv-recovered",
        title: "عنوان مختلف تمامًا",
        messageCount: 2,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-recovered",
      title: "عنوان مختلف تمامًا",
      messages: [
        {
          id: "msg-1",
          role: "USER" as const,
          content: query,
          createdAt: now,
        },
        {
          id: "msg-2",
          role: "ASSISTANT" as const,
          content: "إجابة محفوظة [1].",
          createdAt: now,
          citations: [citation],
        },
      ],
    });
    mockedSendChatMessage.mockRejectedValue(
      new ChatRequestError(504, "Failed to get an answer."),
    );

    await renderWithHistory();
    await askQuestion(query);

    expect(await screen.findByText(/إجابة محفوظة/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "[1]" })).toBeInTheDocument();
    expect(info).toHaveBeenCalledWith(
      "[chat-recovery] matched by recency fallback",
      { conversationId: "conv-recovered" },
    );

    info.mockRestore();
  });

  it("names the unverified marker in a degraded fresh answer", async () => {
    mockResponse({
      answer: "الحكم الأول [1] والمرجع [9].",
      citations: [citation],
      citationsDegraded: true,
      droppedCitationCount: 1,
      droppedCitationIds: ["[9]"],
    });

    render(<Chat />);
    await askQuestion("ما الحكم؟");

    const notice = await screen.findByRole("status");

    expect(notice).toHaveTextContent("لم يتم التحقق من المصدر [9]");
    expect(document.querySelector(".sources")).toBeInTheDocument();
  });

  it("shows the total-drop notice without naming missing markers", async () => {
    mockResponse({
      answer: "المعلومات المتاحة لا تكفي للإجابة بشكل موثوق.",
      citations: [],
      citationsDegraded: true,
      droppedCitationCount: 1,
      droppedCitationIds: ["[9]"],
    });

    render(<Chat />);
    await askQuestion("ما الحكم؟");

    const notice = await screen.findByRole("status");

    expect(notice).toHaveTextContent("تعذّر التحقق من مصادر الإجابة");
    expect(notice).not.toHaveTextContent("[9]");
  });

  it("keeps naming the unverified marker after a reloaded recovery", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const query = "سؤال مستعاد فيه تنبيه الاستشهاد";
    const now = new Date(Date.now() + 10_000).toISOString();

    mockedFetchConversations.mockResolvedValue([
      {
        id: "conv-degraded",
        title: "محادثة فيها استشهاد غير موثق",
        messageCount: 2,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-degraded",
      title: "محادثة فيها استشهاد غير موثق",
      messages: [
        {
          id: "msg-1",
          role: "USER" as const,
          content: query,
          createdAt: now,
        },
        {
          id: "msg-2",
          role: "ASSISTANT" as const,
          content: "إجابة محفوظة [1] والمرجع [9].",
          createdAt: now,
          citations: [citation],
          citationsDegraded: true,
          droppedCitationCount: 1,
          droppedCitationIds: ["[9]"],
        },
      ],
    });
    mockedSendChatMessage.mockRejectedValue(
      new ChatRequestError(504, "Failed to get an answer."),
    );

    await renderWithHistory();
    await askQuestion(query);

    const notice = await screen.findByRole("status");

    expect(notice).toHaveTextContent("لم يتم التحقق من المصدر [9]");
    expect(document.querySelector(".sources")).toHaveTextContent("المادة 35");

    info.mockRestore();
  });

  it("recovers when the database clock is ahead of the client", async () => {
    const query = "سؤال مع انحراف الساعة";
    const ahead = new Date(Date.now() + 45_000).toISOString();

    mockedFetchConversations.mockResolvedValue([
      {
        id: "conv-ahead",
        title: "عنوان مختلف",
        messageCount: 2,
        createdAt: ahead,
        updatedAt: ahead,
      },
    ]);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-ahead",
      title: "عنوان مختلف",
      messages: [
        { id: "m1", role: "USER" as const, content: query, createdAt: ahead },
        {
          id: "m2",
          role: "ASSISTANT" as const,
          content: "إجابة محفوظة رغم انحراف الساعة.",
          createdAt: ahead,
        },
      ],
    });
    mockedSendChatMessage.mockRejectedValue(
      new ChatRequestError(504, "Failed to get an answer."),
    );

    await renderWithHistory();
    await askQuestion(query);

    expect(
      await screen.findByText(/إجابة محفوظة رغم انحراف الساعة/),
    ).toBeInTheDocument();
  });

  it("refuses a stale title match instead of swallowing the new turn", async () => {
    const old = "2026-01-01T10:00:00.000Z";
    const query = "سؤال قديم العنوان";

    mockedFetchConversations.mockResolvedValue([
      {
        id: "conv-stale",
        title: query,
        messageCount: 2,
        createdAt: old,
        updatedAt: old,
      },
    ]);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-stale",
      title: query,
      messages: [
        { id: "m1", role: "USER" as const, content: query, createdAt: old },
        {
          id: "m2",
          role: "ASSISTANT" as const,
          content: "إجابة قديمة.",
          createdAt: old,
        },
      ],
    });
    mockedSendChatMessage.mockRejectedValue(
      new ChatRequestError(504, "Failed to get an answer."),
    );

    await renderWithHistory();
    await askQuestion(query);

    expect(await screen.findByText("Failed to get an answer.")).toBeInTheDocument();
    expect(screen.queryByText("إجابة قديمة.")).not.toBeInTheDocument();
    expect(document.querySelector(".message.user")).toHaveTextContent(query);
  });

  it("refuses to verify an old turn in the active conversation", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const user = userEvent.setup();
    const old = "2026-01-01T10:00:00.000Z";
    const query = "سؤال مكرر";

    mockedFetchConversations.mockResolvedValue(sidebarConversations);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-9",
      title: "سؤال سابق",
      messages: [
        { id: "m1", role: "USER" as const, content: query, createdAt: old },
        {
          id: "m2",
          role: "ASSISTANT" as const,
          content: "إجابة سابقة.",
          createdAt: old,
        },
      ],
    });
    mockedSendChatMessage.mockRejectedValue(
      new ChatRequestError(504, "Failed to get an answer."),
    );

    await renderWithHistory();
    await user.click(await screen.findByText("سؤال سابق"));
    await askQuestion(query);

    expect(await screen.findByText("Failed to get an answer.")).toBeInTheDocument();
    expect(info).not.toHaveBeenCalledWith(
      "[chat-recovery] matched by active conversation",
      expect.anything(),
    );

    info.mockRestore();
  });

  it("recovers a fresh answer in the active conversation", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const user = userEvent.setup();
    const query = "سؤال في محادثة قائمة";
    const now = new Date(Date.now() + 10_000).toISOString();

    mockedFetchConversations.mockResolvedValue(sidebarConversations);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-9",
      title: "سؤال سابق",
      messages: [
        { id: "m1", role: "USER" as const, content: query, createdAt: now },
        {
          id: "m2",
          role: "ASSISTANT" as const,
          content: "إجابة جديدة محفوظة.",
          createdAt: now,
        },
      ],
    });
    mockedSendChatMessage.mockRejectedValue(
      new ChatRequestError(504, "Failed to get an answer."),
    );

    await renderWithHistory();
    await user.click(await screen.findByText("سؤال سابق"));
    await askQuestion(query);

    expect(await screen.findByText(/إجابة جديدة محفوظة/)).toBeInTheDocument();
    expect(info).toHaveBeenCalledWith(
      "[chat-recovery] matched by active conversation",
      { conversationId: "conv-9" },
    );

    info.mockRestore();
  });

  it("refuses a conversation whose last question differs", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const user = userEvent.setup();
    const now = new Date(Date.now() + 10_000).toISOString();

    mockedFetchConversations.mockResolvedValue(sidebarConversations);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-9",
      title: "سؤال سابق",
      messages: [
        {
          id: "m1",
          role: "USER" as const,
          content: "سؤال مختلف تمامًا",
          createdAt: now,
        },
        {
          id: "m2",
          role: "ASSISTANT" as const,
          content: "إجابة غير ذات صلة.",
          createdAt: now,
        },
      ],
    });
    mockedSendChatMessage.mockRejectedValue(
      new ChatRequestError(504, "Failed to get an answer."),
    );

    await renderWithHistory();
    await user.click(await screen.findByText("سؤال سابق"));
    await askQuestion("سؤال جديد تمامًا");

    expect(await screen.findByText("Failed to get an answer.")).toBeInTheDocument();
    expect(info).not.toHaveBeenCalledWith(
      "[chat-recovery] matched by active conversation",
      expect.anything(),
    );

    info.mockRestore();
  });
});

describe("Global sidebar and chat", () => {
  let scrollToMock: ReturnType<typeof vi.fn>;
  let originalScrollTo: PropertyDescriptor | undefined;

  beforeEach(() => {
    pushMock.mockClear();
    mockedSendChatMessage.mockReset();
    mockedFetchConversation.mockReset();
    mockedFetchConversations.mockReset().mockResolvedValue([]);

    scrollToMock = vi.fn();
    originalScrollTo = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "scrollTo",
    );
    Object.defineProperty(Element.prototype, "scrollTo", {
      configurable: true,
      writable: true,
      value: scrollToMock,
    });
  });

  afterEach(() => {
    if (originalScrollTo) {
      Object.defineProperty(Element.prototype, "scrollTo", originalScrollTo);
    } else {
      delete (Element.prototype as unknown as Record<string, unknown>)
        .scrollTo;
    }
  });

  it("opens and closes the drawer from the navbar button", async () => {
    const user = userEvent.setup();

    render(
      <UserProvider initialUser={signedInUser}>
        <NavbarProvider>
          <Navbar />
          <Sidebar />
          <Chat />
        </NavbarProvider>
      </UserProvider>,
    );

    const menu = screen.getByRole("button", { name: "القائمة" });
    const drawer = document.getElementById("app-sidebar");

    expect(drawer).not.toHaveClass("app-sidebar--open");

    await user.click(menu);

    expect(drawer).toHaveClass("app-sidebar--open");
    expect(menu).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("navigation", { name: "روابط التنقل" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "إغلاق القائمة" }));

    expect(drawer).not.toHaveClass("app-sidebar--open");
    expect(menu).toHaveAttribute("aria-expanded", "false");
  });

  it("loads a conversation chosen from the drawer and closes it", async () => {
    const user = userEvent.setup();

    mockedFetchConversations.mockResolvedValue([
      {
        id: "conv-7",
        title: "سؤال من القائمة",
        messageCount: 2,
        createdAt: "2026-08-01T10:00:00.000Z",
        updatedAt: "2026-08-02T10:00:00.000Z",
      },
    ]);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-7",
      title: "سؤال من القائمة",
      messages: [
        {
          id: "m1",
          role: "USER" as const,
          content: "ما هي مدة الإخطار؟",
          createdAt: "2026-08-01T10:00:00.000Z",
        },
        {
          id: "m2",
          role: "ASSISTANT" as const,
          content: "المادة [1] تحدد المدة.",
          createdAt: "2026-08-01T10:00:05.000Z",
        },
      ],
    });

    render(
      <UserProvider initialUser={signedInUser}>
        <NavbarProvider>
          <Navbar />
          <Sidebar />
          <Chat />
        </NavbarProvider>
      </UserProvider>,
    );

    await user.click(screen.getByRole("button", { name: "القائمة" }));
    await user.click(await screen.findByText("سؤال من القائمة"));

    expect(mockedFetchConversation).toHaveBeenCalledWith("conv-7");
    expect(await screen.findByText("ما هي مدة الإخطار؟")).toBeInTheDocument();
    expect(document.getElementById("app-sidebar")).not.toHaveClass(
      "app-sidebar--open",
    );
  });

  it("loads a conversation from the desktop column without closing it", async () => {
    const user = userEvent.setup();
    const originalMatchMedia = Object.getOwnPropertyDescriptor(
      window,
      "matchMedia",
    );

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query === "(min-width: 1024px)",
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(() => false),
      })),
    });

    mockedFetchConversations.mockResolvedValue([
      {
        id: "conv-desktop",
        title: "سؤال من العمود",
        messageCount: 2,
        createdAt: "2026-08-01T10:00:00.000Z",
        updatedAt: "2026-08-02T10:00:00.000Z",
      },
    ]);
    mockedFetchConversation.mockResolvedValue({
      id: "conv-desktop",
      title: "سؤال من العمود",
      messages: [
        {
          id: "m1",
          role: "USER" as const,
          content: "ما هي مدة الإخطار؟",
          createdAt: "2026-08-01T10:00:00.000Z",
        },
      ],
    });

    try {
      render(
        <UserProvider initialUser={signedInUser}>
          <NavbarProvider>
            <div className="app-frame">
              <Sidebar />
              <div className="app-main">
                <Navbar />
                <Chat />
              </div>
            </div>
          </NavbarProvider>
        </UserProvider>,
      );

      await user.click(await screen.findByText("سؤال من العمود"));

      expect(mockedFetchConversation).toHaveBeenCalledWith("conv-desktop");
      expect(await screen.findByText("ما هي مدة الإخطار؟")).toBeInTheDocument();
      expect(screen.getByRole("complementary", { name: "القائمة الرئيسية" }))
        .toBeInTheDocument();
      expect(document.getElementById("app-sidebar")).not.toHaveClass(
        "app-sidebar--open",
      );
    } finally {
      if (originalMatchMedia) {
        Object.defineProperty(window, "matchMedia", originalMatchMedia);
      } else {
        delete (window as unknown as Record<string, unknown>).matchMedia;
      }
    }
  });

  it("smoothly scrolls the chat area as a question and answer arrive", async () => {
    mockResponse();

    render(<Chat />);

    const area = document.querySelector(".chat-area") as HTMLElement;

    await askQuestion("سؤال للتمرير");
    await screen.findByText(/يحدد القانون ذلك/);

    await waitFor(() => {
      expect(scrollToMock).toHaveBeenCalledWith(
        expect.objectContaining({
          top: area.scrollHeight,
          behavior: "smooth",
        }),
      );
    });
  });
});

describe("Guest answers", () => {
  beforeEach(() => {
    pushMock.mockClear();
    mockedSendChatMessage.mockReset();
    mockedFetchConversation.mockReset();
    mockedFetchConversations.mockReset().mockResolvedValue([]);
  });

  it("offers a sign-in prompt after an answer without ids", async () => {
    mockResponse();

    render(<Chat />);

    await askQuestion("سؤال ضيف");

    expect(
      await screen.findByRole("link", { name: "سجّل حسابك لتكمل" }),
    ).toHaveAttribute("href", "/sign-in");
  });

  it("does not show the prompt for a persisted signed-in answer", async () => {
    mockedSendChatMessage.mockResolvedValue({
      answer: "وفقًا لـ [1]، يحدد القانون ذلك.",
      citations: [citation],
      generation: { model: "test-model", durationMs: 10 },
      conversationId: "conv-1",
      messageId: "msg-1",
    });

    render(<Chat />);

    await askQuestion("سؤال مسجل");

    expect(await screen.findByText(/يحدد القانون ذلك/)).toBeInTheDocument();
    expect(screen.queryByText(/سجّل حسابك لتكمل/)).not.toBeInTheDocument();
  });

  it("does not look up saved conversations when a guest request fails", async () => {
    mockedSendChatMessage.mockRejectedValueOnce(
      new ChatRequestError(504, "انتهت مهلة الطلب."),
    );

    render(<Chat />);

    await askQuestion("سؤال ضيف");

    expect(await screen.findByText("انتهت مهلة الطلب.")).toBeInTheDocument();
    expect(mockedFetchConversations).not.toHaveBeenCalled();
    expect(mockedFetchConversation).not.toHaveBeenCalled();
  });
});

describe("First impression", () => {
  const corpusFacts = {
    indexedChunkCount: 802,
    evaluationQuestionCount: 200,
    verifiedCitationCount: 200,
  };

  it("shows the three-law corpus line under the example chips", () => {
    render(<Chat corpusFacts={corpusFacts} />);

    const line = screen.getByText(/تغطي قاعدة المعرفة/);
    const n = (value: number) => value.toLocaleString("ar-EG");

    expect(line).toHaveTextContent(
      `تغطي قاعدة المعرفة ثلاثة قوانين (العمل، والمالية العامة، والأحوال الشخصية) و${n(802)} مادة مفهرسة. ` +
        `ومجموعة التقييم ${n(200)} سؤال و${n(200)} استشهاد موثّق.`,
    );
    expect(line).not.toHaveTextContent(`${n(16)} قانونًا`);
    expect(line).not.toHaveTextContent("قانونًا");
  });

  it("keeps the existing disclaimer footer", () => {
    render(<Chat corpusFacts={corpusFacts} />);

    const disclaimer = screen.getByText(
      /الإجابة تجريبية وليست استشارة قانونية ملزمة\./,
    );

    expect(disclaimer).toHaveTextContent(
      "الإجابة تجريبية وليست استشارة قانونية ملزمة.",
    );
    expect(disclaimer).toHaveTextContent(
      "الأسئلة تُرسَل إلى نموذج ذكاء اصطناعي مجاني وقد يراجعها بشر، فلا تكتب بيانات شخصية.",
    );
  });
});

describe("Chat query length limit", () => {
  beforeEach(() => {
    mockedSendChatMessage.mockReset();
    mockedFetchConversation.mockReset();
    mockedFetchConversations.mockReset().mockResolvedValue([]);
  });

  it("shows the counter from 80% and warns instead of truncating above the limit", () => {
    render(<Chat />);

    const textarea = screen.getByLabelText("السؤال القانوني");
    const submit = screen.getByRole("button", { name: "إرسال" });

    expect(textarea).not.toHaveAttribute("maxlength");
    expect(textarea).not.toHaveAttribute("aria-describedby");
    expect(document.getElementById("chat-query-counter")).toBeNull();

    fireEvent.change(textarea, {
      target: { value: "س".repeat(CHAT_QUERY_COUNTER_THRESHOLD - 1) },
    });

    expect(document.getElementById("chat-query-counter")).toBeNull();
    expect(textarea).not.toHaveAttribute("aria-describedby");
    expect(submit).not.toBeDisabled();

    fireEvent.change(textarea, {
      target: { value: "س".repeat(CHAT_QUERY_COUNTER_THRESHOLD) },
    });

    const counter = document.getElementById("chat-query-counter");

    expect(counter).toHaveTextContent(
      `${CHAT_QUERY_COUNTER_THRESHOLD} / ${MAX_CHAT_QUERY_LENGTH}`,
    );
    expect(counter).not.toHaveClass("composer-counter--warning");
    expect(textarea).toHaveAttribute("aria-describedby", "chat-query-counter");
    expect(textarea).not.toHaveAttribute("aria-invalid", "true");

    fireEvent.change(textarea, {
      target: { value: "س".repeat(MAX_CHAT_QUERY_LENGTH) },
    });

    expect(counter).toHaveTextContent(
      `${MAX_CHAT_QUERY_LENGTH} / ${MAX_CHAT_QUERY_LENGTH}`,
    );
    expect(counter).not.toHaveClass("composer-counter--warning");
    expect(submit).not.toBeDisabled();

    fireEvent.change(textarea, {
      target: { value: "س".repeat(MAX_CHAT_QUERY_LENGTH + 1) },
    });

    expect(counter).toHaveTextContent(
      `${MAX_CHAT_QUERY_LENGTH + 1} / ${MAX_CHAT_QUERY_LENGTH}`,
    );
    expect(counter).toHaveTextContent(CHAT_QUERY_TOO_LONG_MESSAGE);
    expect(counter).toHaveClass("composer-counter--warning");
    expect(textarea).toHaveAttribute("aria-describedby", "chat-query-counter");
    expect(textarea).toHaveAttribute("aria-invalid", "true");
    expect(submit).toBeDisabled();
  });

  it("does not submit an over-limit query via Enter", () => {
    render(<Chat />);

    const textarea = screen.getByLabelText("السؤال القانوني");

    fireEvent.change(textarea, {
      target: { value: "س".repeat(MAX_CHAT_QUERY_LENGTH + 1) },
    });
    fireEvent.keyDown(textarea, { key: "Enter" });

    expect(mockedSendChatMessage).not.toHaveBeenCalled();
  });
});
