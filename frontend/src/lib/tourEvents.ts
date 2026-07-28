export const DEMO_CHECKIN_COMPLETED_EVENT = "splash-manager:demo-checkin-completed";
export const DEMO_MEMBER_SEARCH_REQUEST_EVENT = "splash-manager:demo-member-search-requested";

export type DemoCheckinCompletedDetail = {
  personId: string;
  personName: string;
};

export type DemoMemberSearchRequestDetail = {
  query: string;
};

export const announceDemoCheckinCompleted = (detail: DemoCheckinCompletedDetail): void => {
  window.dispatchEvent(new CustomEvent<DemoCheckinCompletedDetail>(DEMO_CHECKIN_COMPLETED_EVENT, { detail }));
};

export const requestDemoMemberSearch = (query: string): void => {
  window.dispatchEvent(
    new CustomEvent<DemoMemberSearchRequestDetail>(DEMO_MEMBER_SEARCH_REQUEST_EVENT, {
      detail: { query }
    })
  );
};
