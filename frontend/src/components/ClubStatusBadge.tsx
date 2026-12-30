import { Badge } from "./ui/badge";

export const ClubStatusBadge = ({ isActive }: { isActive: boolean }) => (
  <Badge variant={isActive ? "success" : "neutral"}>{isActive ? "Active" : "Inactive"}</Badge>
);
