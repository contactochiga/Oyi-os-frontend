import API from "./api";

export type HomeAccessMember = {
  id: string;
  home_id: string;
  role?: string | null;
  status?: string | null;
  permissions?: Record<string, any> | null;
  effective_permissions?: Record<string, "allowed" | "restricted" | "unavailable">;
  editable_permissions?: string[];
  created_at?: string | null;
  users?: {
    id: string;
    email?: string | null;
    full_name?: string | null;
    avatar_url?: string | null;
    profile_image_url?: string | null;
    username?: string | null;
    role?: string | null;
  } | null;
};

export const homeAccessService = {
  async getHomeMemberships(homeId:string):Promise<{members:HomeAccessMember[];canManage:boolean}> {
    if(!homeId)throw new Error("Home context required.");
    const res=await API.get("/home/members");
    const data=res.data;
    if(data?.home_id!==homeId || !Array.isArray(data?.users) || data.users.some((m:HomeAccessMember)=>m.home_id!==homeId))throw new Error("Home membership scope could not be verified.");
    return {members:data.users,canManage:data.can_manage===true};
  },
  async listHomeUsers(_homeId?: string, options: {strict?:boolean} = {}): Promise<HomeAccessMember[]> {
    if(options.strict && _homeId)return (await this.getHomeMemberships(_homeId)).members;
    const res = await API.get("/home/members");
    if (options.strict && !Array.isArray(res.data?.users)) throw new Error("Home membership records unavailable.");
    return Array.isArray(res.data?.users) ? (res.data.users as HomeAccessMember[]) : [];
  },

  async inviteHomeUser(
    _homeId: string,
    input: { email: string; role?: string; permissions?: Record<string, any> }
  ) {
    const res = await API.post("/home/members/invite", input);
    return res.data as {
      message?: string;
      inviteUrl?: string;
      qrDataUrl?: string;
      membership?: HomeAccessMember | null;
    };
  },

  async updateHomeUser(
    membershipId: string,
    patch: {
      role?: string;
      status?: string;
      permissions?: Record<string, any>;
      full_name?: string;
      username?: string;
      email?: string;
    }
  ) {
    const res = await API.patch(`/home/members/${encodeURIComponent(membershipId)}`, patch);
    return res.data as { membership?: HomeAccessMember | null };
  },

  async removeHomeUser(membershipId: string) {
    const res = await API.delete(`/home/members/${encodeURIComponent(membershipId)}`);
    return res.data as { message?: string };
  },
};
