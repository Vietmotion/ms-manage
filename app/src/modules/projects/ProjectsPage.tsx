import { SearchInput } from "../../core/components/SearchInput";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import type { ProjectRecord } from "../../core/types/domain";
import {
  createProject,
  deleteProject,
  subscribeProjects
  ,
  updateProjectStatus
} from "../../core/services/repositories/projects.repository";

const statuses: ProjectRecord["status"][] = ["active", "on_hold", "completed", "archived"];

export function ProjectsPage() {
  const { user } = useAuth();
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ProjectRecord["status"]>("all");

  const canCreate = useMemo(() => {
    return user?.role === "admin" || user?.role === "manager";
  }, [user?.role]);

  const filteredProjects = useMemo(() => {
    return projects.filter((project) => {
      const keyword = searchTerm.trim().toLowerCase();
      const matchesSearch =
        keyword.length === 0 ||
        project.name.toLowerCase().includes(keyword) ||
        project.code.toLowerCase().includes(keyword) ||
        project.description.toLowerCase().includes(keyword);

      const matchesStatus = statusFilter === "all" || project.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [projects, searchTerm, statusFilter]);

  useEffect(() => {
    if (!user) {
      return;
    }

    const unsubscribe = subscribeProjects(
      user.uid,
      user.role,
      (records) => {
        setProjects(records);
        setLoading(false);
      },
      (err) => {
        console.error(err);
        setError("Could not load projects.");
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [user]);

  async function onCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !canCreate) {
      return;
    }

    setError(null);

    try {
      await createProject({
        name: name.trim(),
        code: code.trim(),
        description: description.trim(),
        ownerUid: user.uid,
        createdBy: user.uid
      });

      setName("");
      setCode("");
      setDescription("");
    } catch (err) {
      console.error(err);
      setError("Failed to create project.");
    }
  }

  async function onUpdateStatus(id: string, status: ProjectRecord["status"]) {
    try {
      await updateProjectStatus(id, status);
    } catch (err) {
      console.error(err);
      setError("Failed to update project status.");
    }
  }

  async function onDeleteProject(id: string) {
    try {
      await deleteProject(id);
    } catch (err) {
      console.error(err);
      setError("Failed to delete project.");
    }
  }

  return (
    <div className="stack-gap">
      <div className="panel">
        <h2>Project Management</h2>
        <p>Live projects from Firestore.</p>

        {canCreate ? (
          <form className="form-grid" onSubmit={onCreateProject}>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Project name"
              required
            />
            <input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="Project code"
              required
            />
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Description"
              rows={3}
            />
            <button type="submit" className="primary-btn">
              Create project
            </button>
          </form>
        ) : (
          <p className="muted">Your role can view projects but cannot create new ones.</p>
        )}
      </div>

      <div className="panel">
        <h3>Projects ({projects.length})</h3>
        <div className="form-grid">
          <SearchInput
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search by name, code, description"
          />
          <select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as "all" | ProjectRecord["status"])
            }
          >
            <option value="all">All statuses</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>
        {loading && <p>Loading projects...</p>}
        {error && <p className="error-text">{error}</p>}
        {!loading && filteredProjects.length === 0 ? <p>No projects found.</p> : null}
        <div className="list-grid">
          {filteredProjects.map((project) => (
            <article key={project.id} className="list-item">
              <h4>{project.name}</h4>
              <p>{project.description || "No description"}</p>
              <p className="muted">
                {project.code} | {project.status}
              </p>
              {canCreate ? (
                <div className="inline-actions">
                  <select
                    value={project.status}
                    onChange={(event) =>
                      void onUpdateStatus(project.id, event.target.value as ProjectRecord["status"])
                    }
                  >
                    {statuses.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => void onDeleteProject(project.id)}
                  >
                    Delete
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
