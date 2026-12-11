function getAuthenticatedCollegeId(req) {
  if (!req?.user || req.user.role !== "college_admin") return null;
  return String(req.user.collegeRef?._id || req.user.collegeRef || "");
}

function belongsToAuthenticatedCollege(req, collegeRef) {
  if (!req?.user || req.user.role !== "college_admin") return true;
  const ownCollegeId = getAuthenticatedCollegeId(req);
  return Boolean(ownCollegeId && collegeRef) && String(collegeRef._id || collegeRef) === ownCollegeId;
}

function getAuthenticatedDepartmentId(req) {
  if (!req?.user || !["department_admin", "department_staff"].includes(req.user.role)) return null;
  const departmentId = req.user.departmentRef?._id || req.user.departmentRef;
  return departmentId ? String(departmentId) : null;
}

function belongsToAuthenticatedDepartment(req, departmentRef) {
  if (!req?.user || !["department_admin", "department_staff"].includes(req.user.role)) return true;
  const ownDepartmentId = getAuthenticatedDepartmentId(req);
  const resourceDepartmentId = String(departmentRef?._id || departmentRef || "");
  return Boolean(resourceDepartmentId) && resourceDepartmentId === ownDepartmentId;
}

module.exports = {
  getAuthenticatedCollegeId,
  belongsToAuthenticatedCollege,
  getAuthenticatedDepartmentId,
  belongsToAuthenticatedDepartment,
};
