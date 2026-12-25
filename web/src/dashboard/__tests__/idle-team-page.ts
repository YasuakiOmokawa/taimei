import * as Mutation from "../mutation";

export const IDLE_TEAM_PAGE = {
  canManage: false,
  mutations: {
    SaveMyLevels: Mutation.init(),
    RenameTeam: Mutation.init(),
    AddSkill: Mutation.init(),
    AssignMember: Mutation.init(),
    RemoveSkill: Mutation.init(),
    UnassignMember: Mutation.init(),
    DeleteTeam: Mutation.init(),
  },
};
