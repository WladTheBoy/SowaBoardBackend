import { afterAll, describe, expect, test } from "bun:test";
import {
  cleanupTestUsers,
  createTestUser,
  inviteAndAccept,
  makeFriends,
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
    body: { name: "Shared board", color: "orange" },
  });
  expect(response.status).toBe(201);
  return stringField(response.json, "id");
}

function invite(from: TestUser, projectId: string, userId: string) {
  return request("POST", `/projects/${projectId}/invitations`, {
    token: from.token,
    body: { userId },
  });
}

afterAll(async () => {
  await cleanupTestUsers(createdUsers);
});

describe("POST /projects/{id}/invitations", () => {
  test("invites a friend and lists the invitation on both sides", async () => {
    const [owner, friend] = [await newUser(), await newUser()];
    await makeFriends(owner, friend);
    const projectId = await createProject(owner);

    const created = await invite(owner, projectId, friend.id);
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      project: { id: projectId, name: "Shared board", color: "orange" },
      inviter: { id: owner.id, username: owner.username },
      invitee: { id: friend.id, username: friend.username },
      status: "pending",
    });
    const invitationId = stringField(created.json, "id");

    const projectSide = await request("GET", `/projects/${projectId}/invitations`, {
      token: owner.token,
    });
    expect(projectSide.status).toBe(200);
    expect(projectSide.json).toMatchObject([{ id: invitationId }]);

    const inviteeSide = await request("GET", "/project-invitations", { token: friend.token });
    expect(inviteeSide.status).toBe(200);
    expect(inviteeSide.json).toMatchObject([{ id: invitationId }]);

    const duplicate = await invite(owner, projectId, friend.id);
    expect(duplicate.status).toBe(409);
    expect(duplicate.json).toEqual({ error: "User has already been invited" });
  });

  test("rejects non-friends, yourself, non-owners and non-members", async () => {
    const [owner, member, stranger, memberFriend] = [
      await newUser(),
      await newUser(),
      await newUser(),
      await newUser(),
    ];
    await makeFriends(owner, member);
    await makeFriends(member, memberFriend);
    const projectId = await createProject(owner);
    await inviteAndAccept(owner, projectId, member);

    const notFriend = await invite(owner, projectId, stranger.id);
    expect(notFriend.status).toBe(403);
    expect(notFriend.json).toEqual({ error: "Only friends can be invited" });

    const self = await invite(owner, projectId, owner.id);
    expect(self.status).toBe(400);
    expect(self.json).toEqual({ error: "You cannot invite yourself" });

    const byMember = await invite(member, projectId, memberFriend.id);
    expect(byMember.status).toBe(403);
    expect(byMember.json).toEqual({ error: "Only the project owner can invite members" });

    const byStranger = await invite(stranger, projectId, owner.id);
    expect(byStranger.status).toBe(404);

    const alreadyMember = await invite(owner, projectId, member.id);
    expect(alreadyMember.status).toBe(409);
    expect(alreadyMember.json).toEqual({ error: "User is already a member" });
  });
});

describe("responding to invitations", () => {
  test("accepting makes the invitee a member", async () => {
    const [owner, friend, other] = [await newUser(), await newUser(), await newUser()];
    await makeFriends(owner, friend);
    const projectId = await createProject(owner);
    const invitationId = stringField((await invite(owner, projectId, friend.id)).json, "id");

    const byOther = await request("POST", `/project-invitations/${invitationId}/accept`, {
      token: other.token,
    });
    expect(byOther.status).toBe(404);

    const accepted = await request("POST", `/project-invitations/${invitationId}/accept`, {
      token: friend.token,
    });
    expect(accepted.status).toBe(200);
    expect(accepted.json).toEqual({
      id: projectId,
      name: "Shared board",
      color: "orange",
      role: "member",
    });

    const again = await request("POST", `/project-invitations/${invitationId}/accept`, {
      token: friend.token,
    });
    expect(again.status).toBe(404);

    const projects = await request("GET", "/projects", { token: friend.token });
    expect(projects.json).toMatchObject([{ id: projectId, role: "member" }]);

    const pending = await request("GET", "/project-invitations", { token: friend.token });
    expect(pending.json).toEqual([]);
  });

  test("declining keeps the user out and allows a new invitation", async () => {
    const [owner, friend] = [await newUser(), await newUser()];
    await makeFriends(owner, friend);
    const projectId = await createProject(owner);
    const invitationId = stringField((await invite(owner, projectId, friend.id)).json, "id");

    const declined = await request("POST", `/project-invitations/${invitationId}/decline`, {
      token: friend.token,
    });
    expect(declined.status).toBe(204);

    const detail = await request("GET", `/projects/${projectId}`, { token: friend.token });
    expect(detail.status).toBe(404);

    const accept = await request("POST", `/project-invitations/${invitationId}/accept`, {
      token: friend.token,
    });
    expect(accept.status).toBe(404);

    const reinvite = await invite(owner, projectId, friend.id);
    expect(reinvite.status).toBe(201);
  });
});

describe("DELETE /projects/{id}/invitations/{invitationId}", () => {
  test("lets only the owner withdraw a pending invitation", async () => {
    const [owner, member, friend] = [await newUser(), await newUser(), await newUser()];
    await makeFriends(owner, member);
    await makeFriends(owner, friend);
    const projectId = await createProject(owner);
    await inviteAndAccept(owner, projectId, member);
    const invitationId = stringField((await invite(owner, projectId, friend.id)).json, "id");
    const path = `/projects/${projectId}/invitations/${invitationId}`;

    const byMember = await request("DELETE", path, { token: member.token });
    expect(byMember.status).toBe(403);

    const byOwner = await request("DELETE", path, { token: owner.token });
    expect(byOwner.status).toBe(204);

    const pending = await request("GET", "/project-invitations", { token: friend.token });
    expect(pending.json).toEqual([]);

    const again = await request("DELETE", path, { token: owner.token });
    expect(again.status).toBe(404);
  });
});

describe("project members", () => {
  test("lists members with the owner first", async () => {
    const [owner, member, stranger] = [await newUser(), await newUser(), await newUser()];
    await makeFriends(owner, member);
    const projectId = await createProject(owner);
    await inviteAndAccept(owner, projectId, member);

    const list = await request("GET", `/projects/${projectId}/members`, { token: member.token });
    expect(list.status).toBe(200);
    expect(list.json).toMatchObject([
      { userId: owner.id, username: owner.username, role: "owner" },
      { userId: member.id, username: member.username, role: "member" },
    ]);

    const byStranger = await request("GET", `/projects/${projectId}/members`, {
      token: stranger.token,
    });
    expect(byStranger.status).toBe(404);
  });

  test("lets the owner remove members and members leave", async () => {
    const [owner, first, second] = [await newUser(), await newUser(), await newUser()];
    await makeFriends(owner, first);
    await makeFriends(owner, second);
    const projectId = await createProject(owner);
    await inviteAndAccept(owner, projectId, first);
    await inviteAndAccept(owner, projectId, second);
    const memberPath = (user: TestUser) => `/projects/${projectId}/members/${user.id}`;

    const byMember = await request("DELETE", memberPath(second), { token: first.token });
    expect(byMember.status).toBe(403);

    const ownerLeaves = await request("DELETE", memberPath(owner), { token: owner.token });
    expect(ownerLeaves.status).toBe(409);
    expect(ownerLeaves.json).toEqual({ error: "The project owner cannot leave the project" });

    const removed = await request("DELETE", memberPath(second), { token: owner.token });
    expect(removed.status).toBe(204);
    expect((await request("GET", `/projects/${projectId}`, { token: second.token })).status).toBe(
      404,
    );

    const left = await request("DELETE", memberPath(first), { token: first.token });
    expect(left.status).toBe(204);
    expect((await request("GET", `/projects/${projectId}`, { token: first.token })).status).toBe(
      404,
    );

    const members = await request("GET", `/projects/${projectId}/members`, {
      token: owner.token,
    });
    expect(members.json).toMatchObject([{ userId: owner.id, role: "owner" }]);
  });
});

describe("DELETE /projects/{id} with invitations", () => {
  test("deletes a project that has invitation history", async () => {
    const [owner, member, declining, pending] = [
      await newUser(),
      await newUser(),
      await newUser(),
      await newUser(),
    ];
    await makeFriends(owner, member);
    await makeFriends(owner, declining);
    await makeFriends(owner, pending);
    const projectId = await createProject(owner);
    await inviteAndAccept(owner, projectId, member);
    const declinedId = stringField((await invite(owner, projectId, declining.id)).json, "id");
    await request("POST", `/project-invitations/${declinedId}/decline`, {
      token: declining.token,
    });
    await invite(owner, projectId, pending.id);

    const deleted = await request("DELETE", `/projects/${projectId}`, { token: owner.token });
    expect(deleted.status).toBe(204);

    const invitations = await request("GET", "/project-invitations", { token: pending.token });
    expect(invitations.json).toEqual([]);
  });
});

describe("POST /projects/{id}/transfer-ownership", () => {
  function transfer(from: TestUser, projectId: string, userId: string) {
    return request("POST", `/projects/${projectId}/transfer-ownership`, {
      token: from.token,
      body: { userId },
    });
  }

  test("swaps the roles and hands over owner rights", async () => {
    const [owner, member, friendOfMember] = [await newUser(), await newUser(), await newUser()];
    await makeFriends(owner, member);
    await makeFriends(member, friendOfMember);
    const projectId = await createProject(owner);
    await inviteAndAccept(owner, projectId, member);

    const transferred = await transfer(owner, projectId, member.id);
    expect(transferred.status).toBe(200);
    expect(transferred.json).toEqual({
      id: projectId,
      name: "Shared board",
      color: "orange",
      role: "member",
    });

    const members = await request("GET", `/projects/${projectId}/members`, {
      token: owner.token,
    });
    expect(members.json).toMatchObject([
      { userId: member.id, role: "owner" },
      { userId: owner.id, role: "member" },
    ]);
    const newOwnerView = await request("GET", `/projects/${projectId}`, { token: member.token });
    expect(newOwnerView.json).toMatchObject({ role: "owner" });

    const invited = await invite(member, projectId, friendOfMember.id);
    expect(invited.status).toBe(201);

    const formerOwnerDeletes = await request("DELETE", `/projects/${projectId}`, {
      token: owner.token,
    });
    expect(formerOwnerDeletes.status).toBe(403);

    const formerOwnerLeaves = await request(
      "DELETE",
      `/projects/${projectId}/members/${owner.id}`,
      { token: owner.token },
    );
    expect(formerOwnerLeaves.status).toBe(204);

    const deleted = await request("DELETE", `/projects/${projectId}`, { token: member.token });
    expect(deleted.status).toBe(204);
  });

  test("rejects members, non-members, non-member targets and yourself", async () => {
    const [owner, member, stranger] = [await newUser(), await newUser(), await newUser()];
    await makeFriends(owner, member);
    const projectId = await createProject(owner);
    await inviteAndAccept(owner, projectId, member);

    const byMember = await transfer(member, projectId, member.id);
    expect(byMember.status).toBe(403);
    expect(byMember.json).toEqual({ error: "Only the project owner can transfer ownership" });

    const byStranger = await transfer(stranger, projectId, stranger.id);
    expect(byStranger.status).toBe(404);
    expect(byStranger.json).toEqual({ error: "Project not found" });

    const toStranger = await transfer(owner, projectId, stranger.id);
    expect(toStranger.status).toBe(404);
    expect(toStranger.json).toEqual({ error: "Member not found" });

    const toSelf = await transfer(owner, projectId, owner.id);
    expect(toSelf.status).toBe(400);
    expect(toSelf.json).toEqual({ error: "You already own this project" });

    const members = await request("GET", `/projects/${projectId}/members`, {
      token: owner.token,
    });
    expect(members.json).toMatchObject([
      { userId: owner.id, role: "owner" },
      { userId: member.id, role: "member" },
    ]);
  });
});
