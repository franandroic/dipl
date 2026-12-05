#define TINYOBJLOADER_IMPLEMENTATION
#include <tiny_obj_loader.h>

#include "ModelLoader.hpp"

//Helpers here so that we don't need to include tinyobj in the header for function declarations
namespace {

	//hash struct for undordered_map
	struct IndexTripleHash {
		size_t operator()(const tinyobj::index_t &index) const {
			size_t h = std::hash<int>()(index.vertex_index);
			h = h * 31 + std::hash<int>()(index.texcoord_index);
			h = h * 31 + std::hash<int>()(index.normal_index);
			return h;
		}
	};

	//equal struct for unordered_map
	struct IndexTripleEqual {
		bool operator()(const tinyobj::index_t &a, const tinyobj::index_t &b) const {
			return a.vertex_index == b.vertex_index
				&& a.texcoord_index == b.texcoord_index
				&& a.normal_index == b.normal_index;
		}
	};

	glm::vec3 positionOf(const tinyobj::attrib_t &attrib, const tinyobj::index_t &index) {

		return {
			attrib.vertices[3 * index.vertex_index + 0],
			attrib.vertices[3 * index.vertex_index + 1],
			attrib.vertices[3 * index.vertex_index + 2]
		};
	}

	glm::vec2 texCoordOf(const tinyobj::attrib_t &attrib, const tinyobj::index_t &index) {

		if (index.texcoord_index < 0) return { 0.0f, 0.0f };

		return {
			attrib.texcoords[2 * index.texcoord_index + 0],
			1.0f - attrib.texcoords[2 * index.texcoord_index + 1]
		};
	}

	glm::vec3 normalOf(const tinyobj::attrib_t &attrib, const tinyobj::index_t &index) {

		return {
			attrib.normals[3 * index.normal_index + 0],
			attrib.normals[3 * index.normal_index + 1],
			attrib.normals[3 * index.normal_index + 2]
		};
	}

	Vertex makeVertex(const glm::vec3 &pos, const glm::vec2 &texCoord, const glm::vec3 &normal) {

		Vertex vertex{};
		vertex.pos = pos;
		vertex.color = { 1.0f, 1.0f, 1.0f };
		vertex.texCoord = texCoord;
		vertex.normal = normal;

		return vertex;
	}

	//face normal, pointing out of a triangle
	glm::vec3 faceNormal(const glm::vec3 &a, const glm::vec3 &b, const glm::vec3 &c) {

		glm::vec3 n = glm::cross(b - a, c - a);
		float length = glm::length(n);

		return length > 0.0f ? n / length : glm::vec3(0.0f, 1.0f, 0.0f);
	}

	//angle of the triangle at the corner at
	float cornerAngle(const glm::vec3 &at, const glm::vec3 &b, const glm::vec3 &c) {

		glm::vec3 u = b - at;
		glm::vec3 v = c - at;

		float lengths = glm::length(u) * glm::length(v);
		if (lengths <= 0.0f) return 0.0f;

		return std::acos(std::clamp(glm::dot(u, v) / lengths, -1.0f, 1.0f));
	}

	//Gives a vertex an index
	void emit(
		const Vertex &vertex,
		std::unordered_map<Vertex, uint32_t> &uniqueVertices,
		std::vector<Vertex> &vertices,
		std::vector<uint32_t> &indices
	) {
		auto [it, inserted] = uniqueVertices.try_emplace(vertex, static_cast<uint32_t>(vertices.size()));
		if (inserted) vertices.push_back(vertex);

		indices.push_back(it->second);
	}

	//FROM FILE: one vertex per distinct index triple, with the file's own normals. Lossless
	void buildFromFile(
		const tinyobj::attrib_t &attrib,
		const std::vector<tinyobj::index_t> &corners,
		std::vector<Vertex> &vertices,
		std::vector<uint32_t> &indices
	) {

		//Mapping tinyobj indices to indices with the custom hash and equator
		std::unordered_map<tinyobj::index_t, uint32_t, IndexTripleHash, IndexTripleEqual> uniqueCorners;

		for (const tinyobj::index_t &corner : corners) {

			auto [it, inserted] = uniqueCorners.try_emplace(corner, static_cast<uint32_t>(vertices.size()));
			if (inserted) {
				vertices.push_back(makeVertex(positionOf(attrib, corner), texCoordOf(attrib, corner), normalOf(attrib, corner)));
			}

			indices.push_back(it->second);
		}
	}

	//FLAT: every corner of a triangle gets the triangle's own normal
	void buildFlat(
		const tinyobj::attrib_t &attrib,
		const std::vector<tinyobj::index_t> &corners,
		std::vector<Vertex> &vertices,
		std::vector<uint32_t> &indices
	) {
		
		std::unordered_map<Vertex, uint32_t> uniqueVertices;

		for (size_t t = 0; t + 2 < corners.size(); t += 3) {

			glm::vec3 p[3];
			for (int k = 0; k < 3; k++)
				p[k] = positionOf(attrib, corners[t + k]);

			glm::vec3 n = faceNormal(p[0], p[1], p[2]);

			for (int k = 0; k < 3; k++)
				emit(makeVertex(p[k], texCoordOf(attrib, corners[t + k]), n), uniqueVertices, vertices, indices);
		}
	}

	//SMOOTH: every position gets one normal, the average of the normals of the triangles around it.
	void buildSmooth(
		const tinyobj::attrib_t &attrib,
		const std::vector<tinyobj::index_t> &corners,
		std::vector<Vertex> &vertices,
		std::vector<uint32_t> &indices
	) {

		//First pass: add up the weighted triangle normals around every position
		std::unordered_map<glm::vec3, glm::vec3> summedNormals;

		for (size_t t = 0; t + 2 < corners.size(); t += 3) {

			glm::vec3 p[3];
			for (int k = 0; k < 3; k++)
				p[k] = positionOf(attrib, corners[t + k]);

			glm::vec3 n = faceNormal(p[0], p[1], p[2]);

			for (int k = 0; k < 3; k++)
				summedNormals[p[k]] += n * cornerAngle(p[k], p[(k + 1) % 3], p[(k + 2) % 3]);
		}

		//Second pass: give every corner its position's averaged normal
		std::unordered_map<Vertex, uint32_t> uniqueVertices;

		for (size_t t = 0; t + 2 < corners.size(); t += 3) {

			glm::vec3 p[3];
			for (int k = 0; k < 3; k++) p[k] = positionOf(attrib, corners[t + k]);

			for (int k = 0; k < 3; k++) {

				glm::vec3 sum = summedNormals[p[k]];
				float length = glm::length(sum);

				//The normals around a position can cancel out (where two sides of a paper-thin sheet meet);
				//the triangle's own normal is then the only meaningful choice
				glm::vec3 normal = length > 1e-6f ? sum / length : faceNormal(p[0], p[1], p[2]);

				emit(makeVertex(p[k], texCoordOf(attrib, corners[t + k]), normal), uniqueVertices, vertices, indices);
			}
		}
	}
}

ModelLoader::ModelLoader() {

	path = "";
}

void ModelLoader::load(std::vector<Vertex> &vertices, std::vector<uint32_t> &indices, NormalMode mode) {

	tinyobj::attrib_t attrib;
	std::vector<tinyobj::shape_t> shapes;
	std::vector<tinyobj::material_t> materials;
	std::string err;

	if (path == "") {
		throw std::runtime_error("Loading path not set!");
	}

	if (!tinyobj::LoadObj(&attrib, &shapes, &materials, nullptr, &err, path.c_str())) {
		throw std::runtime_error(err);
	}

	//The corners of all the faces of all the shapes, three per triangle in order
	//(tinyobj splits every face into triangles while loading)
	std::vector<tinyobj::index_t> corners;
	for (const auto &shape : shapes) {
		corners.insert(corners.end(), shape.mesh.indices.begin(), shape.mesh.indices.end());
	}

	//Taking normals from the file needs one for every corner, so a file that's missing any gets smooth ones
	if (mode == NormalMode::FromFile) {
		for (const tinyobj::index_t &corner : corners) {
			if (corner.normal_index < 0) {
				mode = NormalMode::Smooth;
				break;
			}
		}
	}

	switch (mode) {
	
	case NormalMode::FromFile:
		buildFromFile(attrib, corners, vertices, indices);
		break;

	case NormalMode::Flat:
		buildFlat(attrib, corners, vertices, indices);
		break;

	case NormalMode::Smooth:
		buildSmooth(attrib, corners, vertices, indices);
		break;

	}
}

void ModelLoader::setPath(std::string inPath) {

	path = inPath;
}