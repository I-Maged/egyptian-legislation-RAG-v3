import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import ErrorPage from "./error";

describe("error page", () => {
  it("retries and links home without showing the raw error", () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const reset = vi.fn();

    render(<ErrorPage error={new Error("secret-db-detail")} reset={reset} />);

    expect(screen.getByText("تعذّر تحميل الصفحة")).toBeInTheDocument();
    expect(screen.queryByText(/secret-db-detail/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "العودة إلى المحادثة" }),
    ).toHaveAttribute("href", "/");

    fireEvent.click(screen.getByRole("button", { name: "إعادة المحاولة" }));

    expect(reset).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalled();

    consoleError.mockRestore();
  });
});
