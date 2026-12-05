#include "Engine.hpp"

Engine::Engine() :
	myContext(),
	myModelLoader(),
	myImageLoader(),
	myLoader(),
	myWindow(WIDTH, HEIGHT, "Vulkan"),
	myEngineUtility() {

	assert(!active && "Engine already exists!");
	active = this;
}

Engine::~Engine() {

	if (active == this) active = nullptr;
}

void Engine::run() {

	initialize();
	renderLoop();
}

void Engine::initialize() {

	myLoader.setModelLoader(&myModelLoader);
	myLoader.setImageLoader(&myImageLoader);

	myDevice = std::make_unique<Device>(myEngineUtility.instance, myWindow.window);

	mySwapChain = std::make_unique<SwapChain>(myWindow.window);
	mySwapChain->createImageViews();

	myShaderCompiler = std::make_unique<ShaderCompiler>();
	myPipelineCache = std::make_unique<PipelineCache>();

	myScene = std::make_unique<Scene>();
	myContext.activeScene = myScene.get();

	Camera &camera = myScene->getCamera();
	camera.position = glm::vec3(0.0f, 5.0f, 16.5f);
	camera.target = glm::vec3(0.0f, 0.0f, 0.0f);
	camera.farPlane = 50.0f;

	LightSource &light = myScene->getLight();
	light.position = glm::vec3(0.0f, 4.0f, 0.0f);
	light.intensity = 1.5f;

	myRenderer = std::make_unique<Renderer>(
		myWindow,
		*myScene,
		MAX_FRAMES_IN_FLIGHT
	);

	//THE AXES OF THE WORLD, at the origin
	myScene->add(std::make_unique<Axes>(AXES_SHADERS, 100.0f));

	//SKETCH MATERIAL
	/*
	MaterialPass::Settings normalPass;
	normalPass.shaders = NORMAL_SHADERS;
	normalPass.rendersOffscreen = true;
	normalPass.offscreenFormat = VK_FORMAT_R16G16B16A16_SFLOAT;
	normalPass.offscreenDepth = true;

	MaterialPass::Settings colorPass;
	colorPass.shaders = PHONG_SHADERS;
	colorPass.rendersOffscreen = true;
	colorPass.offscreenDepth = true;

	MaterialPass::Settings sketchPass;
	sketchPass.shaders = SKETCH_SHADERS;
	sketchPass.passInputs = { 0, 1 };
	sketchPass.hasFullscreenContext = true;
	sketchPass.raster.cullMode = VK_CULL_MODE_NONE;
	sketchPass.raster.depthTest = false;
	sketchPass.raster.depthWrite = false;
	sketchPass.raster.blend = PipelineDescription::BlendMode::Alpha;

	Material &sketchMaterial = createMaterial({ normalPass, colorPass, sketchPass });
	*/
	
	//EDGE-DETECTION MATERIAL
	MaterialPass::Settings gpositionPass;
	gpositionPass.shaders = GPOSITION_SHADERS;
	gpositionPass.rendersOffscreen = true;
	gpositionPass.offscreenFormat = VK_FORMAT_R32G32B32A32_SFLOAT;
	gpositionPass.offscreenDepth = true;

	MaterialPass::Settings gnormalPass;
	gnormalPass.shaders = GNORMAL_SHADERS;
	gnormalPass.rendersOffscreen = true;
	gnormalPass.offscreenFormat = VK_FORMAT_R32G32B32A32_SFLOAT;
	gnormalPass.offscreenDepth = true;

	MaterialPass::Settings edgesPass;
	edgesPass.shaders = EDGE_DETECTOR_SHADERS;
	edgesPass.passInputs = { 0, 1 };
	edgesPass.hasFullscreenContext = true;
	edgesPass.rendersOffscreen = true;
	edgesPass.offscreenFormat = VK_FORMAT_R8G8B8A8_UNORM;
	edgesPass.offscreenDepth = false;
	edgesPass.raster.cullMode = VK_CULL_MODE_NONE;
	edgesPass.raster.depthTest = false;
	edgesPass.raster.depthWrite = false;
	edgesPass.raster.blend = PipelineDescription::BlendMode::Opaque;

	MaterialPass::Settings debugPass;
	debugPass.shaders = EDGE_DEBUG_SHADERS;
	debugPass.passInputs = { 0, 1, 2 };
	debugPass.hasFullscreenContext = true;
	debugPass.raster.cullMode = VK_CULL_MODE_NONE;
	debugPass.raster.depthTest = false;
	debugPass.raster.depthWrite = false;
	debugPass.raster.blend = PipelineDescription::BlendMode::Alpha;

	Material &edgeMaterial = createMaterial({ gpositionPass, gnormalPass, edgesPass, debugPass });

	//Normal modes per mesh
	const std::vector<ModelLoader::NormalMode> NORMAL_MODES{
		ModelLoader::NormalMode::Flat,
		ModelLoader::NormalMode::Smooth,
		ModelLoader::NormalMode::Smooth,
		ModelLoader::NormalMode::Flat,
		ModelLoader::NormalMode::Smooth
	};

	//Creating props for display and debug
	const float PROP_SPACING = 3.0f;
	const float rowStart = -0.5f * PROP_SPACING * static_cast<float>(MODEL_PATHS.size() - 1);
	for (size_t i = 0; i < MODEL_PATHS.size(); i++) {

		Mesh &mesh = loadMesh(MODEL_PATHS[i], NORMAL_MODES[i]);
		glm::vec3 position(rowStart + PROP_SPACING * static_cast<float>(i), 0.0f, 0.0f);

		myScene->add(
			std::make_unique<Prop>(
				mesh,
				edgeMaterial,
				std::make_unique<SimpleLitUD>(light, position),
				std::make_unique<MouseDragUO>(&light)
			)
		);
	}
}

void Engine::renderLoop() {

	auto previousTime = std::chrono::steady_clock::now();

	while (!glfwWindowShouldClose(myWindow.window)) {

		glfwPollEvents();

		for (auto &inputCommand : myWindow.getInputCommands()) inputCommand->execute();
		myWindow.resumeInput();
		
		auto currentTime = std::chrono::steady_clock::now();
		float dt = std::chrono::duration<float, std::chrono::seconds::period>(currentTime - previousTime).count();
		previousTime = currentTime;

		myScene->update(dt);
		
		myRenderer->render(myWindow.framebufferResized);
		myWindow.framebufferResized = false;
	}

	vkDeviceWaitIdle(Device::active->logical);
}

Mesh &Engine::loadMesh(const std::string &path, ModelLoader::NormalMode mode) {

	std::vector<Vertex> vertices;
	std::vector<uint32_t> indices;

	myModelLoader.setPath(path);
	myLoader.loadModel(vertices, indices, mode);

	myMeshes.push_back(std::make_unique<Mesh>(std::move(vertices), std::move(indices)));

	return *myMeshes.back();
}

Texture &Engine::loadTexture(const std::string &path) {

	myImageLoader.setPath(path);

	int texWidth, texHeight, texChannels;
	unsigned char *pixels = myLoader.loadImage(&texWidth, &texHeight, &texChannels);
	if (!pixels) {
		throw std::runtime_error("Failed to load texture image: " + path);
	}

	//The pixels are only needed until they're uploaded, and have to be freed even if that throws
	try {
		myTextures.push_back(std::make_unique<Texture>(pixels, texWidth, texHeight, texChannels));
	} catch (...) {
		myLoader.unloadImage(pixels);
		throw;
	}

	myLoader.unloadImage(pixels);

	return *myTextures.back();
}

Material &Engine::createMaterial(const PipelineDescription::ShaderSource &shaders, const Texture *texture) {

	myMaterials.push_back(std::make_unique<Material>(shaders, texture));

	return *myMaterials.back();
}

Material &Engine::createMaterial(const std::vector<MaterialPass::Settings> &passes) {

	myMaterials.push_back(std::make_unique<Material>(passes));

	return *myMaterials.back();
}