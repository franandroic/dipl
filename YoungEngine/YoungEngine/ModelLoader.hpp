#pragma once

#include <unordered_map>
#include <stdexcept>
#include <string>
#include <algorithm>
#include <cmath>

#include "Vertex.hpp"

class ModelLoader {

	//TODO: Make this an abstract class with concrete implementations to pass to Loader

public:

	enum class NormalMode {
		FromFile,
		Flat,
		Smooth
	};

	ModelLoader();

	void load(std::vector<Vertex> &vertices, std::vector<uint32_t> &indices, NormalMode mode = NormalMode::FromFile);

	void setPath(std::string inPath);

private:

	std::string path;

};