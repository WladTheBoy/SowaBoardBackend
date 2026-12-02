import { afterAll, describe, expect, test } from "bun:test";
import {
  inviteAndAccept,
  makeFriends,
  cleanupTestUsers,
  createTestUser,
  request,
  stringField,
  type TestUser,
} from "./helpers";

const createdUsers: TestUser[] = [];

async function newUser(): Promise<TestUser> {
  const user = await createTestUser();
  createdUsers.push(user);
  return user;
}

async function createProject(owner: TestUser): Promise<string> {
  const response = await request("POST", "/projects", {
    token: owner.token,
    body: { name: "Test project", color: "violet" },
  });
  expect(response.status).toBe(201);
  return stringField(response.json, "id");
}

function ticketBody(projectId: string) {
  return {
    projectId,
    title: "Test ticket",
    description: "",
    priority: "Mittel",
    assignee: "nobody",
    status: "todo",
    label: "test",
  };
}

afterAll(async () => {
  await cleanupTestUsers(createdUsers);
});

describe("POST /projects", () => {
  test("makes the creator the owner", async () => {
    const owner = await newUser();

    const created = await request("POST", "/projects", {
      token: owner.token,
      body: { name: "Board", color: "cyan" },
    });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ name: "Board", color: "cyan", role: "owner" });

    const list = await request("GET", "/projects", { token: owner.token });
    expect(list.status).toBe(200);
    expect(list.json).toEqual([
      { id: stringField(created.json, "id"), name: "Board", color: "cyan", role: "owner" },
    ]);
  });
});

describe("project visibility", () => {
  test("hides a project from non-members", async () => {
    const [owner, stranger] = [await newUser(), await newUser()];
    const projectId = await createProject(owner);

    const list = await request("GET", "/projects", { token: stranger.token });
    expect(list.json).toEqual([]);

    const detail = await request("GET", `/projects/${projectId}`, { token: stranger.token });
    expect(detail.status).toBe(404);

    const patch = await request("PATCH", `/projects/${projectId}`, {
      token: stranger.token,
      body: { name: "Taken over" },
    });
    expect(patch.status).toBe(404);

    const ticket = await request("POST", "/tickets", {
      token: stranger.token,
      body: ticketBody(projectId),
    });
    expect(ticket.status).toBe(404);
  });

  test("lets a member see and edit the project", async () => {
    const [owner, member] = [await newUser(), await newUser()];
    const projectId = await createProject(owner);
    await makeFriends(owner, member);
    await inviteAndAccept(owner, projectId, member);

    const list = await request("GET", "/projects", { token: member.token });
    expect(list.json).toEqual([
      { id: projectId, name: "Test project", color: "violet", role: "member" },
    ]);

    const patch = await request("PATCH", `/projects/${projectId}`, {
      token: member.token,
      body: { name: "Renamed" },
    });
    expect(patch.status).toBe(200);
    expect(patch.json).toMatchObject({ name: "Renamed", role: "member" });

    const ownerView = await request("GET", `/projects/${projectId}`, { token: owner.token });
    expect(ownerView.json).toMatchObject({ name: "Renamed", role: "owner" });
  });

  test("shares tickets and pages between members", async () => {
    const [owner, member, stranger] = [await newUser(), await newUser(), await newUser()];
    const projectId = await createProject(owner);
    await makeFriends(owner, member);
    await inviteAndAccept(owner, projectId, member);

    const ticket = await request("POST", "/tickets", {
      token: member.token,
      body: ticketBody(projectId),
    });
    expect(ticket.status).toBe(201);
    const ticketId = stringField(ticket.json, "id");

    const page = await request("POST", "/pages", {
      token: owner.token,
      body: { projectId, title: "Notes" },
    });
    expect(page.status).toBe(201);
    const pageId = stringField(page.json, "id");

    expect((await request("GET", `/tickets/${ticketId}`, { token: owner.token })).status).toBe(200);
    expect((await request("GET", `/pages/${pageId}`, { token: member.token })).status).toBe(200);
    expect((await request("GET", `/tickets/${ticketId}`, { token: stranger.token })).status).toBe(
      404,
    );
    expect((await request("GET", `/pages/${pageId}`, { token: stranger.token })).status).toBe(404);
  });
});

describe("DELETE /projects/{id}", () => {
  test("is only allowed for the owner", async () => {
    const [owner, member, stranger] = [await newUser(), await newUser(), await newUser()];
    const projectId = await createProject(owner);
    await makeFriends(owner, member);
    await inviteAndAccept(owner, projectId, member);

    const byMember = await request("DELETE", `/projects/${projectId}`, { token: member.token });
    expect(byMember.status).toBe(403);
    expect(byMember.json).toEqual({ error: "Only the project owner can delete the project" });

    const byStranger = await request("DELETE", `/projects/${projectId}`, {
      token: stranger.token,
    });
    expect(byStranger.status).toBe(404);

    const byOwner = await request("DELETE", `/projects/${projectId}`, { token: owner.token });
    expect(byOwner.status).toBe(204);

    const afterwards = await request("GET", `/projects/${projectId}`, { token: member.token });
    expect(afterwards.status).toBe(404);
  });

  test("keeps the project and its members when tickets remain", async () => {
    const [owner, member] = [await newUser(), await newUser()];
    const projectId = await createProject(owner);
    await makeFriends(owner, member);
    await inviteAndAccept(owner, projectId, member);
    await request("POST", "/tickets", { token: owner.token, body: ticketBody(projectId) });

    const deleted = await request("DELETE", `/projects/${projectId}`, { token: owner.token });
    expect(deleted.status).toBe(409);

    const memberView = await request("GET", `/projects/${projectId}`, { token: member.token });
    expect(memberView.status).toBe(200);
  });
});
