import { useMutation } from "@tanstack/react-query";
import { fetchSiteLink, postReplaceSiteLink } from "../lib/api";

// The link is a way into a family's details, so it is asked for when needed and forgotten right after.
export const useSiteLink = () => useMutation({ mutationFn: fetchSiteLink, gcTime: 0 });
export const useReplaceSiteLink = () => useMutation({ mutationFn: postReplaceSiteLink, gcTime: 0 });
