import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute";

function renderProtectedPage(role) {
  return render(
    <MemoryRouter initialEntries={["/protected"]}>
      <Routes>
        <Route
          path="/protected"
          element={
            <ProtectedRoute role={role}>
              <h1>Protected Dashboard</h1>
            </ProtectedRoute>
          }
        />

        <Route path="/login" element={<h1>Login Page</h1>} />
        <Route path="/colleges" element={<h1>Colleges Page</h1>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("Authentication and route protection", () => {

  test("Guest user redirects to login", async () => {
    renderProtectedPage();

    expect(
      await screen.findByText("Login Page")
    ).toBeInTheDocument();
  });

  test("User without token redirects to login", async () => {
    localStorage.setItem("user", JSON.stringify({
      role: "student"
    }));

    renderProtectedPage();

    expect(
      await screen.findByText("Login Page")
    ).toBeInTheDocument();
  });

  test("Logged-in student can access dashboard", () => {
    localStorage.setItem("token", "dummy-test-token");

    localStorage.setItem("user", JSON.stringify({
      role: "student"
    }));

    renderProtectedPage();

    expect(
      screen.getByText("Protected Dashboard")
    ).toBeInTheDocument();
  });

  test("Student cannot access admin page", async () => {
    localStorage.setItem("token", "dummy-test-token");

    localStorage.setItem("user", JSON.stringify({
      role: "student"
    }));

    renderProtectedPage("admin");

    expect(
      await screen.findByText("Colleges Page")
    ).toBeInTheDocument();
  });

  test("Admin can access admin page", () => {
    localStorage.setItem("token", "dummy-test-token");

    localStorage.setItem("user", JSON.stringify({
      role: "admin"
    }));

    renderProtectedPage("admin");

    expect(
      screen.getByText("Protected Dashboard")
    ).toBeInTheDocument();
  });

});